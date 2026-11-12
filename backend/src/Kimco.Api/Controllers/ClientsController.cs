using Kimco.Api.Auth;
using Kimco.Api.Contracts;
using Kimco.Domain.Crm;
using Kimco.Domain.Users;
using Kimco.Infrastructure.Data;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Kimco.Api.Controllers;

[ApiController]
[Route("api/clients")]
public class ClientsController(KimcoDbContext db) : ControllerBase
{
    /// <param name="followUp">"overdue" | "pending" | "none" — filter by follow-up situation.</param>
    [HttpGet]
    [HasPermission(Permissions.ClientsView)]
    public async Task<PagedResult<ClientListItemDto>> List(string? q, ClientStatus? status, Guid? ownerId,
        string? followUp, int page = 1, int pageSize = 25)
    {
        var query = db.Clients.AsNoTracking().VisibleTo(User);
        if (!string.IsNullOrWhiteSpace(q))
        {
            var t = q.Trim().ToLower();
            query = query.Where(c => c.Name.ToLower().Contains(t) || (c.TradeName != null && c.TradeName.ToLower().Contains(t))
                || (c.TaxId != null && c.TaxId.ToLower().Contains(t)) || (c.City != null && c.City.ToLower().Contains(t))
                || c.Contacts.Any(k => k.FullName.ToLower().Contains(t)));
        }
        if (status is not null) query = query.Where(c => c.Status == status);
        if (ownerId is not null) query = query.Where(c => c.OwnerId == ownerId);

        var now = DateTime.UtcNow;
        query = followUp switch
        {
            "overdue" => query.Where(c => c.FollowUps.Any(f => f.Status == FollowUpStatus.Pending && f.DueAt < now)),
            "pending" => query.Where(c => c.FollowUps.Any(f => f.Status == FollowUpStatus.Pending)),
            "none" => query.Where(c => !c.FollowUps.Any(f => f.Status == FollowUpStatus.Pending)),
            _ => query,
        };

        var total = await query.CountAsync();
        var items = await query.OrderBy(c => c.Name).Skip((page - 1) * pageSize).Take(pageSize)
            .Select(c => new ClientListItemDto(c.Id, c.Name, c.TradeName, c.TaxId, c.Industry, c.City, c.Status, c.Origin,
                c.Owner == null ? null : new UserRefDto(c.Owner.Id, c.Owner.FullName),
                c.Contacts.OrderByDescending(k => k.IsPrimary).Select(k => k.FullName).FirstOrDefault(),
                c.CreatedAt,
                c.Activities.OrderByDescending(a => a.OccurredAt).Select(a => (DateTime?)a.OccurredAt).FirstOrDefault(),
                c.FollowUps.Where(f => f.Status == FollowUpStatus.Pending).OrderBy(f => f.DueAt).Select(f => (DateTime?)f.DueAt).FirstOrDefault()))
            .ToListAsync();
        return new PagedResult<ClientListItemDto>(items, total, page, pageSize);
    }

    [HttpGet("{id:guid}")]
    [HasPermission(Permissions.ClientsView)]
    public async Task<ActionResult<ClientDetailDto>> Get(Guid id)
    {
        var c = await db.Clients.AsNoTracking().VisibleTo(User).Include(x => x.Owner).Include(x => x.Contacts)
            .FirstOrDefaultAsync(x => x.Id == id);
        if (c is null) return NotFound();

        var activities = await db.Activities.AsNoTracking().Where(a => a.ClientId == id)
            .OrderByDescending(a => a.OccurredAt).ToDtos().ToListAsync();
        var followUps = await db.FollowUps.AsNoTracking().Where(f => f.ClientId == id)
            .OrderBy(f => f.Status != FollowUpStatus.Pending).ThenBy(f => f.DueAt).ToDtos().ToListAsync();

        return new ClientDetailDto(c.Id, c.Name, c.TradeName, c.TaxId, c.Industry, c.Email, c.Phone, c.Website, c.Address,
            c.City, c.Region, c.Notes, c.Status, c.Origin, c.Owner is null ? null : new UserRefDto(c.Owner.Id, c.Owner.FullName),
            c.CreatedAt,
            c.Contacts.OrderByDescending(k => k.IsPrimary).ThenBy(k => k.FullName).Select(ToDto).ToList(),
            activities, followUps);
    }

    [HttpPost]
    [HasPermission(Permissions.ClientsManage)]
    public async Task<ActionResult<ClientDetailDto>> Create(SaveClientRequest req)
    {
        if (await DuplicateTaxId(req.TaxId, null) is { } dup) return dup;
        var client = new Client { OwnerId = User.GetUserId() };
        Apply(client, req);
        db.Clients.Add(client);
        await db.SaveChangesAsync();
        return CreatedAtAction(nameof(Get), new { id = client.Id }, (await Get(client.Id)).Value);
    }

    [HttpPut("{id:guid}")]
    [HasPermission(Permissions.ClientsManage)]
    public async Task<IActionResult> Update(Guid id, SaveClientRequest req)
    {
        var client = await db.Clients.VisibleTo(User).FirstOrDefaultAsync(c => c.Id == id);
        if (client is null) return NotFound();
        if (await DuplicateTaxId(req.TaxId, id) is { } dup) return dup;
        Apply(client, req);
        await db.SaveChangesAsync();
        return NoContent();
    }

    [HttpPost("visit")]
    [HasPermission(Permissions.ClientsManage)]
    public async Task<ActionResult<object>> RegisterVisit(RegisterVisitRequest req)
    {
        var me = User.GetUserId();
        Client? client;
        if (req.ClientId is { } clientId)
        {
            client = await db.Clients.VisibleTo(User).FirstOrDefaultAsync(c => c.Id == clientId);
            if (client is null) return Problem(statusCode: 400, title: "El cliente seleccionado no existe.");
        }
        else if (req.NewClient is not null)
        {
            if (await DuplicateTaxId(req.NewClient.TaxId, null) is { } dup) return dup;
            client = new Client { OwnerId = me };
            Apply(client, req.NewClient);
            client.OwnerId ??= me;
            db.Clients.Add(client);
        }
        else return Problem(statusCode: 400, title: "Selecciona un cliente existente o ingresa uno nuevo.");

        ClientContact? firstContact = null;
        foreach (var c in req.NewContacts ?? [])
        {
            var contact = new ClientContact { Client = client };
            Apply(contact, c);
            db.ClientContacts.Add(contact);
            firstContact ??= contact;
        }

        db.Activities.Add(new Activity
        {
            Client = client, Type = ActivityType.Visit, Subject = req.Subject.Clean(), Body = req.Notes.Trim(),
            OccurredAt = req.VisitedAt, AuthorId = me, Contact = firstContact,
        });

        if (req.RequiresFollowUp)
        {
            if (req.FollowUp is null) return Problem(statusCode: 400, title: "Indica la fecha y el detalle del seguimiento.");
            var f = CrmQueries.NewFollowUp(req.FollowUp, me);
            f.Client = client;
            db.FollowUps.Add(f);
        }

        await db.SaveChangesAsync();
        return new { clientId = client.Id };
    }

    [HttpPost("{id:guid}/activities")]
    [HasPermission(Permissions.ClientsManage)]
    public async Task<ActionResult<ActivityDto>> AddActivity(Guid id, CreateActivityRequest req)
    {
        if (!await db.Clients.VisibleTo(User).AnyAsync(c => c.Id == id)) return NotFound();
        if (req.ContactId is not null && !await db.ClientContacts.AnyAsync(k => k.Id == req.ContactId && k.ClientId == id))
            return Problem(statusCode: 400, title: "El contacto no pertenece a este cliente.");

        var activity = new Activity
        {
            ClientId = id, Type = req.Type, Subject = req.Subject.Clean(), Body = req.Body.Trim(),
            OccurredAt = req.OccurredAt ?? DateTime.UtcNow, AuthorId = User.GetUserId(), ContactId = req.ContactId,
        };
        db.Activities.Add(activity);
        await db.SaveChangesAsync();
        return await db.Activities.Where(a => a.Id == activity.Id).ToDtos().FirstAsync();
    }

    // ---------- Contacts ----------

    [HttpPost("{id:guid}/contacts")]
    [HasPermission(Permissions.ClientsManage)]
    public async Task<ActionResult<ContactDto>> AddContact(Guid id, SaveContactRequest req)
    {
        var client = await db.Clients.VisibleTo(User).Include(c => c.Contacts).FirstOrDefaultAsync(c => c.Id == id);
        if (client is null) return NotFound();

        var contact = new ClientContact { ClientId = id };
        Apply(contact, req);
        if (client.Contacts.Count == 0) contact.IsPrimary = true;
        if (contact.IsPrimary) client.Contacts.ForEach(k => k.IsPrimary = false);
        db.ClientContacts.Add(contact);
        await db.SaveChangesAsync();
        return ToDto(contact);
    }

    [HttpPut("{id:guid}/contacts/{contactId:guid}")]
    [HasPermission(Permissions.ClientsManage)]
    public async Task<IActionResult> UpdateContact(Guid id, Guid contactId, SaveContactRequest req)
    {
        var client = await db.Clients.VisibleTo(User).Include(c => c.Contacts).FirstOrDefaultAsync(c => c.Id == id);
        var contact = client?.Contacts.FirstOrDefault(k => k.Id == contactId);
        if (contact is null) return NotFound();

        Apply(contact, req);
        if (contact.IsPrimary) client!.Contacts.Where(k => k.Id != contactId).ToList().ForEach(k => k.IsPrimary = false);
        await db.SaveChangesAsync();
        return NoContent();
    }

    [HttpDelete("{id:guid}/contacts/{contactId:guid}")]
    [HasPermission(Permissions.ClientsManage)]
    public async Task<IActionResult> DeleteContact(Guid id, Guid contactId)
    {
        if (!await db.Clients.VisibleTo(User).AnyAsync(c => c.Id == id)) return NotFound();
        var contact = await db.ClientContacts.FirstOrDefaultAsync(k => k.Id == contactId && k.ClientId == id);
        if (contact is null) return NotFound();
        // Keep the history: activities stay on the client, just without the person.
        await db.Activities.Where(a => a.ContactId == contactId).ExecuteUpdateAsync(s => s.SetProperty(a => a.ContactId, (Guid?)null));
        db.ClientContacts.Remove(contact);
        await db.SaveChangesAsync();
        return NoContent();
    }

    private async Task<ActionResult?> DuplicateTaxId(string? taxId, Guid? exceptId)
    {
        var t = taxId.Clean();
        if (t is null) return null;
        var other = await db.Clients.AsNoTracking().Where(c => c.TaxId == t && c.Id != exceptId)
            .Select(c => c.Name).FirstOrDefaultAsync();
        if (other is null) return null;
        return ValidationProblem(new ValidationProblemDetails(new Dictionary<string, string[]>
        {
            ["taxId"] = [$"Este RUT ya está registrado para «{other}»."],
        }));
    }

    private static void Apply(Client c, SaveClientRequest r)
    {
        c.Name = r.Name.Trim();
        c.TradeName = r.TradeName.Clean();
        c.TaxId = r.TaxId.Clean();
        c.Industry = r.Industry.Clean();
        c.Email = r.Email.Clean()?.ToLowerInvariant();
        c.Phone = r.Phone.Clean();
        c.Website = r.Website.Clean();
        c.Address = r.Address.Clean();
        c.City = r.City.Clean();
        c.Region = r.Region.Clean();
        c.Notes = r.Notes.Clean();
        c.Status = r.Status;
        c.Origin = r.Origin;
        if (r.OwnerId is not null) c.OwnerId = r.OwnerId;
    }

    private static void Apply(ClientContact k, SaveContactRequest r)
    {
        k.FullName = r.FullName.Trim();
        k.Position = r.Position.Clean();
        k.Email = r.Email.Clean()?.ToLowerInvariant();
        k.Phone = r.Phone.Clean();
        k.IsPrimary = r.IsPrimary;
    }

    private static ContactDto ToDto(ClientContact k) => new(k.Id, k.FullName, k.Position, k.Email, k.Phone, k.IsPrimary);
}
