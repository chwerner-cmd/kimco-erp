using Kimco.Api.Auth;
using Kimco.Api.Contracts;
using Kimco.Domain.Crm;
using Kimco.Domain.Users;
using Kimco.Infrastructure.Data;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Kimco.Api.Controllers;

[ApiController]
[Route("api/leads")]
public class LeadsController(KimcoDbContext db) : ControllerBase
{
    private static readonly Dictionary<LeadStatus, string> StatusLabels = new()
    {
        [LeadStatus.New] = "Nuevo", [LeadStatus.Contacted] = "Contactado", [LeadStatus.Qualified] = "Calificado",
        [LeadStatus.Converted] = "Convertido", [LeadStatus.Discarded] = "Descartado",
    };

    [HttpGet]
    [HasPermission(Permissions.LeadsView)]
    public async Task<PagedResult<LeadListItemDto>> List(string? q, LeadStatus? status, LeadSource? source,
        Guid? assignedToId, bool? unassigned, int page = 1, int pageSize = 25)
    {
        var query = db.Leads.AsNoTracking().VisibleTo(User);
        if (!string.IsNullOrWhiteSpace(q))
        {
            var t = q.Trim().ToLower();
            query = query.Where(l => l.FullName.ToLower().Contains(t) || (l.Email != null && l.Email.ToLower().Contains(t))
                || (l.Company != null && l.Company.ToLower().Contains(t)) || (l.Phone != null && l.Phone.Contains(t)));
        }
        if (status is not null) query = query.Where(l => l.Status == status);
        if (source is not null) query = query.Where(l => l.Source == source);
        if (assignedToId is not null) query = query.Where(l => l.AssignedToId == assignedToId);
        if (unassigned == true) query = query.Where(l => l.AssignedToId == null);

        var total = await query.CountAsync();
        var items = await query.OrderByDescending(l => l.CreatedAt).Skip((page - 1) * pageSize).Take(pageSize)
            .ToListItems().ToListAsync();
        return new PagedResult<LeadListItemDto>(items, total, page, pageSize);
    }

    /// <summary>Lead counts per status, for the pipeline tabs.</summary>
    [HttpGet("summary")]
    [HasPermission(Permissions.LeadsView)]
    public async Task<Dictionary<LeadStatus, int>> Summary()
    {
        var counts = await db.Leads.AsNoTracking().VisibleTo(User).GroupBy(l => l.Status)
            .Select(g => new { g.Key, Count = g.Count() }).ToListAsync();
        return Enum.GetValues<LeadStatus>().ToDictionary(s => s, s => counts.FirstOrDefault(c => c.Key == s)?.Count ?? 0);
    }

    [HttpGet("{id:guid}")]
    [HasPermission(Permissions.LeadsView)]
    public async Task<ActionResult<LeadDetailDto>> Get(Guid id)
    {
        var l = await db.Leads.AsNoTracking().VisibleTo(User).Include(x => x.AssignedTo).Include(x => x.Client)
            .FirstOrDefaultAsync(x => x.Id == id);
        if (l is null) return NotFound();

        var activities = await db.Activities.AsNoTracking().Where(a => a.LeadId == id)
            .OrderByDescending(a => a.OccurredAt).ToDtos().ToListAsync();
        var followUps = await db.FollowUps.AsNoTracking().Where(f => f.LeadId == id)
            .OrderBy(f => f.Status != FollowUpStatus.Pending).ThenBy(f => f.DueAt).ToDtos().ToListAsync();

        return new LeadDetailDto(l.Id, l.FullName, l.Email, l.Phone, l.Company, l.Subject, l.Message, l.Source,
            l.SourceDetail, l.Status, l.AssignedTo is null ? null : new UserRefDto(l.AssignedTo.Id, l.AssignedTo.FullName),
            l.ClientId, l.Client?.TradeName ?? l.Client?.Name, l.CreatedAt, activities, followUps);
    }

    [HttpPost]
    [HasPermission(Permissions.LeadsManage)]
    public async Task<ActionResult<LeadDetailDto>> Create(SaveLeadRequest req)
    {
        var lead = new Lead();
        Apply(lead, req);
        db.Leads.Add(lead);
        await db.SaveChangesAsync();
        return CreatedAtAction(nameof(Get), new { id = lead.Id }, (await Get(lead.Id)).Value);
    }

    [HttpPut("{id:guid}")]
    [HasPermission(Permissions.LeadsManage)]
    public async Task<IActionResult> Update(Guid id, SaveLeadRequest req)
    {
        var lead = await db.Leads.VisibleTo(User).FirstOrDefaultAsync(l => l.Id == id);
        if (lead is null) return NotFound();
        Apply(lead, req);
        await db.SaveChangesAsync();
        return NoContent();
    }

    [HttpPost("{id:guid}/status")]
    [HasPermission(Permissions.LeadsManage)]
    public async Task<IActionResult> ChangeStatus(Guid id, ChangeLeadStatusRequest req)
    {
        var lead = await db.Leads.VisibleTo(User).FirstOrDefaultAsync(l => l.Id == id);
        if (lead is null) return NotFound();
        if (req.Status == LeadStatus.Converted)
            return Problem(statusCode: 400, title: "Usa la acción «Convertir en cliente» para convertir un contacto.");
        if (lead.Status == req.Status) return NoContent();

        db.Activities.Add(new Activity
        {
            LeadId = id, Type = ActivityType.StatusChange, AuthorId = User.GetUserId(),
            Subject = $"{StatusLabels[lead.Status]} → {StatusLabels[req.Status]}",
            Body = req.Comment.Clean() ?? "",
        });
        lead.Status = req.Status;
        // Taking action on an unassigned lead makes it yours.
        lead.AssignedToId ??= User.GetUserId();
        await db.SaveChangesAsync();
        return NoContent();
    }

    [HttpPost("{id:guid}/assign")]
    [HasPermission(Permissions.LeadsManage)]
    public async Task<IActionResult> Assign(Guid id, AssignRequest req)
    {
        var lead = await db.Leads.VisibleTo(User).FirstOrDefaultAsync(l => l.Id == id);
        if (lead is null) return NotFound();
        if (req.UserId is not null && !await db.Users.AnyAsync(u => u.Id == req.UserId && u.IsActive))
            return Problem(statusCode: 400, title: "El usuario no existe o está inactivo.");
        lead.AssignedToId = req.UserId;
        await db.SaveChangesAsync();
        return NoContent();
    }

    [HttpPost("{id:guid}/activities")]
    [HasPermission(Permissions.LeadsManage)]
    public async Task<ActionResult<ActivityDto>> AddActivity(Guid id, CreateActivityRequest req)
    {
        var lead = await db.Leads.VisibleTo(User).FirstOrDefaultAsync(l => l.Id == id);
        if (lead is null) return NotFound();

        var activity = new Activity
        {
            LeadId = id, Type = req.Type, Subject = req.Subject.Clean(), Body = req.Body.Trim(),
            OccurredAt = req.OccurredAt ?? DateTime.UtcNow, AuthorId = User.GetUserId(),
        };
        db.Activities.Add(activity);
        // First real interaction with a new lead moves it forward automatically.
        if (lead.Status == LeadStatus.New && req.Type != ActivityType.Note) lead.Status = LeadStatus.Contacted;
        lead.AssignedToId ??= User.GetUserId();
        await db.SaveChangesAsync();
        return await db.Activities.Where(a => a.Id == activity.Id).ToDtos().FirstAsync();
    }

    [HttpPost("{id:guid}/convert")]
    [HasPermission(Permissions.ClientsManage)]
    public async Task<ActionResult<object>> Convert(Guid id, ConvertLeadRequest req)
    {
        var lead = await db.Leads.VisibleTo(User).Include(l => l.FollowUps).FirstOrDefaultAsync(l => l.Id == id);
        if (lead is null) return NotFound();
        if (lead.Status == LeadStatus.Converted) return Problem(statusCode: 409, title: "Este contacto ya fue convertido.");

        var me = User.GetUserId();
        Client client;
        if (req.ExistingClientId is { } existingId)
        {
            var existing = await db.Clients.VisibleTo(User).FirstOrDefaultAsync(c => c.Id == existingId);
            if (existing is null) return Problem(statusCode: 400, title: "El cliente seleccionado no existe.");
            client = existing;
        }
        else
        {
            client = new Client
            {
                Name = req.ClientName.Clean() ?? lead.Company.Clean() ?? lead.FullName,
                TaxId = req.TaxId.Clean(),
                Email = lead.Email,
                Phone = lead.Phone,
                Origin = lead.Source,
                Status = ClientStatus.Prospect,
                OwnerId = lead.AssignedToId ?? me,
            };
            db.Clients.Add(client);
        }

        var contact = new ClientContact
        {
            Client = client, FullName = lead.FullName, Email = lead.Email, Phone = lead.Phone,
            IsPrimary = req.ExistingClientId is null,
        };
        db.ClientContacts.Add(contact);

        db.Activities.Add(new Activity
        {
            Client = client, Type = ActivityType.Note, AuthorId = me, Subject = "Convertido desde contacto",
            Body = string.Join("\n\n", new[] { lead.Subject, lead.Message }.Where(s => !string.IsNullOrWhiteSpace(s))),
        });
        // Pending next steps follow the lead into the client record.
        foreach (var f in lead.FollowUps.Where(f => f.Status == FollowUpStatus.Pending)) f.Client = client;

        lead.Status = LeadStatus.Converted;
        lead.Client = client;
        lead.AssignedToId ??= me;
        await db.SaveChangesAsync();
        return new { clientId = client.Id };
    }

    private static void Apply(Lead lead, SaveLeadRequest req)
    {
        lead.FullName = req.FullName.Trim();
        lead.Email = req.Email.Clean()?.ToLowerInvariant();
        lead.Phone = req.Phone.Clean();
        lead.Company = req.Company.Clean();
        lead.Subject = req.Subject.Clean();
        lead.Message = req.Message.Clean();
        lead.Source = req.Source;
        lead.SourceDetail = req.SourceDetail.Clean();
        lead.AssignedToId = req.AssignedToId;
    }
}
