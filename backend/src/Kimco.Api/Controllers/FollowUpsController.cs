using Kimco.Api.Auth;
using Kimco.Api.Contracts;
using Kimco.Domain.Crm;
using Kimco.Domain.Users;
using Kimco.Infrastructure.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Kimco.Api.Controllers;

[ApiController]
[Route("api/followups")]
[Authorize]
public class FollowUpsController(KimcoDbContext db) : ControllerBase
{
    /// <param name="mine">Only follow-ups assigned to the caller (default). Ignored without crm.viewall.</param>
    [HttpGet]
    public async Task<List<FollowUpDto>> List(FollowUpStatus? status = FollowUpStatus.Pending, bool mine = true,
        Guid? assignedToId = null, DateTime? from = null, DateTime? to = null)
    {
        var query = db.FollowUps.AsNoTracking().VisibleTo(User);
        if (mine) query = query.Where(f => f.AssignedToId == User.GetUserId());
        else if (assignedToId is not null) query = query.Where(f => f.AssignedToId == assignedToId);
        if (status is not null) query = query.Where(f => f.Status == status);
        if (from is not null) query = query.Where(f => f.DueAt >= from);
        if (to is not null) query = query.Where(f => f.DueAt < to);

        query = status == FollowUpStatus.Pending
            ? query.OrderBy(f => f.DueAt)
            : query.OrderByDescending(f => f.CompletedAt ?? f.DueAt);
        return await query.Take(500).ToDtos().ToListAsync();
    }

    [HttpPost]
    [HasPermission(Permissions.FollowUpsManage)]
    public async Task<ActionResult<FollowUpDto>> Create(CreateFollowUpRequest req)
    {
        // A quote follow-up also hangs from the quote's client, so it shows on the client page too.
        var clientId = req.ClientId;
        if (req.QuoteId is not null)
        {
            var quote = await db.Quotes.VisibleTo(User).Where(q => q.Id == req.QuoteId).Select(q => new { q.ClientId }).FirstOrDefaultAsync();
            if (quote is null) return NotFound();
            clientId = quote.ClientId;
        }
        if ((req.LeadId is null) == (clientId is null))
            return Problem(statusCode: 400, title: "El seguimiento debe asociarse a un contacto, un cliente o una cotización.");
        if (req.LeadId is not null && !await db.Leads.VisibleTo(User).AnyAsync(l => l.Id == req.LeadId)) return NotFound();
        if (req.QuoteId is null && req.ClientId is not null && !await db.Clients.VisibleTo(User).AnyAsync(c => c.Id == req.ClientId))
            return NotFound();

        var f = CrmQueries.NewFollowUp(new NewFollowUpRequest(req.Title, req.Notes, req.DueAt, req.Priority, req.AssignedToId),
            User.GetUserId());
        f.LeadId = req.LeadId;
        f.ClientId = clientId;
        f.QuoteId = req.QuoteId;
        db.FollowUps.Add(f);
        await db.SaveChangesAsync();
        return await db.FollowUps.Where(x => x.Id == f.Id).ToDtos().FirstAsync();
    }

    [HttpPut("{id:guid}")]
    [HasPermission(Permissions.FollowUpsManage)]
    public async Task<IActionResult> Update(Guid id, NewFollowUpRequest req)
    {
        var f = await db.FollowUps.VisibleTo(User).FirstOrDefaultAsync(x => x.Id == id);
        if (f is null) return NotFound();
        f.Title = req.Title.Trim();
        f.Notes = req.Notes.Clean();
        f.DueAt = req.DueAt;
        f.Priority = req.Priority;
        if (req.AssignedToId is not null) f.AssignedToId = req.AssignedToId.Value;
        await db.SaveChangesAsync();
        return NoContent();
    }

    /// <summary>Marks a follow-up done, logs the outcome on the timeline, and optionally schedules the next one.</summary>
    [HttpPost("{id:guid}/complete")]
    [HasPermission(Permissions.FollowUpsManage)]
    public async Task<IActionResult> Complete(Guid id, CompleteFollowUpRequest req)
    {
        var f = await db.FollowUps.VisibleTo(User).FirstOrDefaultAsync(x => x.Id == id);
        if (f is null) return NotFound();
        if (f.Status != FollowUpStatus.Pending) return Problem(statusCode: 409, title: "Este seguimiento ya fue cerrado.");

        var me = User.GetUserId();
        f.Status = FollowUpStatus.Done;
        f.CompletedAt = DateTime.UtcNow;
        f.Outcome = req.Outcome.Clean();

        db.Activities.Add(new Activity
        {
            LeadId = f.LeadId, ClientId = f.ClientId, QuoteId = f.QuoteId, Type = ActivityType.Note, AuthorId = me,
            Subject = $"Seguimiento completado: {f.Title}", Body = f.Outcome ?? "",
        });

        if (req.Next is not null)
        {
            var next = CrmQueries.NewFollowUp(req.Next, me);
            next.LeadId = f.LeadId;
            next.ClientId = f.ClientId;
            next.QuoteId = f.QuoteId;
            db.FollowUps.Add(next);
        }
        await db.SaveChangesAsync();
        return NoContent();
    }

    [HttpPost("{id:guid}/cancel")]
    [HasPermission(Permissions.FollowUpsManage)]
    public async Task<IActionResult> Cancel(Guid id)
    {
        var f = await db.FollowUps.VisibleTo(User).FirstOrDefaultAsync(x => x.Id == id);
        if (f is null) return NotFound();
        f.Status = FollowUpStatus.Cancelled;
        f.CompletedAt = DateTime.UtcNow;
        await db.SaveChangesAsync();
        return NoContent();
    }
}
