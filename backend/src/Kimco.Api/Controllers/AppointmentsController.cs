using Kimco.Api.Auth;
using Kimco.Api.Contracts;
using Kimco.Domain.Sales;
using Kimco.Domain.Users;
using Kimco.Infrastructure.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Kimco.Api.Controllers;

[ApiController]
[Route("api/appointments")]
[Authorize]
public class AppointmentsController(KimcoDbContext db) : ControllerBase
{
    /// <summary>Appointments in [from, to). Defaults to the next 14 days.</summary>
    [HttpGet]
    public async Task<ActionResult<List<AppointmentDto>>> List(DateTime? from, DateTime? to, Guid? assignedToId,
        Guid? clientId, Guid? quoteId, bool includeCancelled = false)
    {
        if (!User.CanSeeSchedule()) return Forbid();
        var start = from ?? DateTime.UtcNow.Date;
        var end = to ?? start.AddDays(14);
        var q = db.Appointments.AsNoTracking().Where(a => a.ScheduledAt >= start && a.ScheduledAt < end);
        if (!includeCancelled) q = q.Where(a => a.Status != AppointmentStatus.Cancelled);
        if (assignedToId is not null) q = q.Where(a => a.AssignedToId == assignedToId);
        if (clientId is not null) q = q.Where(a => a.ClientId == clientId);
        if (quoteId is not null) q = q.Where(a => a.QuoteId == quoteId);
        return (await q.OrderBy(a => a.ScheduledAt).ToDtos().ToListAsync()).WithCodes();
    }

    [HttpPost]
    [HasPermission(Permissions.ScheduleManage)]
    public async Task<ActionResult<AppointmentDto>> Create(SaveAppointmentRequest req)
    {
        var a = new Appointment { CreatedById = User.GetUserId() };
        if (await Apply(a, req) is { } invalid) return invalid;
        db.Appointments.Add(a);
        await db.SaveChangesAsync();
        return await Dto(a.Id);
    }

    [HttpPut("{id:guid}")]
    [HasPermission(Permissions.ScheduleManage)]
    public async Task<ActionResult<AppointmentDto>> Update(Guid id, SaveAppointmentRequest req)
    {
        var a = await db.Appointments.FirstOrDefaultAsync(x => x.Id == id);
        if (a is null) return NotFound();
        if (await Apply(a, req) is { } invalid) return invalid;
        await db.SaveChangesAsync();
        return await Dto(id);
    }

    /// <summary>Confirm / cancel / no-show from the ERP; the field app can also close its own appointments.</summary>
    [HttpPost("{id:guid}/status")]
    public async Task<IActionResult> ChangeStatus(Guid id, ChangeAppointmentStatusRequest req)
    {
        var a = await db.Appointments.FirstOrDefaultAsync(x => x.Id == id);
        if (a is null) return NotFound();
        var fieldOwnClose = User.HasPermission(Permissions.FieldWork)
            && req.Status is AppointmentStatus.Done or AppointmentStatus.NoShow;
        if (!User.HasPermission(Permissions.ScheduleManage) && !fieldOwnClose) return Forbid();

        a.Status = req.Status;
        a.DoneAt = req.Status == AppointmentStatus.Done ? DateTime.UtcNow : null;
        await db.SaveChangesAsync();
        return NoContent();
    }

    private async Task<ActionResult?> Apply(Appointment a, SaveAppointmentRequest r)
    {
        if (!await db.Clients.AnyAsync(c => c.Id == r.ClientId))
            return Problem(statusCode: 400, title: "El cliente no existe.");
        if (r.QuoteId is { } qid && !await db.Quotes.AnyAsync(q => q.Id == qid && q.ClientId == r.ClientId))
            return Problem(statusCode: 400, title: "La cotización no corresponde a este cliente.");
        if (r.AssignedToId is { } uid && !await db.Users.AnyAsync(u => u.Id == uid && u.IsActive))
            return Problem(statusCode: 400, title: "El responsable no existe o está inactivo.");

        a.Type = r.Type;
        a.ClientId = r.ClientId;
        a.QuoteId = r.QuoteId;
        a.ScheduledAt = r.ScheduledAt;
        a.DurationMinutes = r.DurationMinutes;
        a.Address = r.Address.Clean();
        a.ContactName = r.ContactName.Clean();
        a.ContactPhone = r.ContactPhone.Clean();
        a.ExpectedTires = r.ExpectedTires;
        a.Notes = r.Notes.Clean();
        a.AssignedToId = r.AssignedToId;
        return null;
    }

    private async Task<AppointmentDto> Dto(Guid id) =>
        (await db.Appointments.AsNoTracking().Where(a => a.Id == id).ToDtos().ToListAsync()).WithCodes()[0];
}

[ApiController]
[Route("api/field")]
public class FieldController(KimcoDbContext db) : ControllerBase
{
    /// <summary>Home of the field app: my appointments (overdue + next 7 days) and the jobs with work pending.</summary>
    [HttpGet("home")]
    [HasPermission(Permissions.FieldWork)]
    public async Task<FieldHomeDto> Home()
    {
        var me = User.GetUserId();
        var from = DateTime.UtcNow.Date.AddDays(-7);
        var to = DateTime.UtcNow.Date.AddDays(8);
        var appointments = (await db.Appointments.AsNoTracking()
            .Where(a => (a.AssignedToId == me || a.AssignedToId == null)
                && a.ScheduledAt >= from && a.ScheduledAt < to
                && (a.Status == AppointmentStatus.Scheduled || a.Status == AppointmentStatus.Confirmed
                    || (a.Status == AppointmentStatus.Done && a.DoneAt >= DateTime.UtcNow.Date)))
            .OrderBy(a => a.ScheduledAt).ToDtos().ToListAsync()).WithCodes();

        var inbound = SalesQueries.Inbound;
        var outbound = SalesQueries.Outbound;
        var jobs = await db.Quotes.AsNoTracking().VisibleTo(User)
            .Where(q => q.Status == QuoteStatus.Approved || q.Status == QuoteStatus.InProgress)
            .OrderByDescending(q => q.ApprovedAt).Take(50)
            .Select(q => new FieldJobDto(q.Id, q.Number, "", q.Client.TradeName ?? q.Client.Name, q.Title, q.Status,
                null, q.Fulfillment, q.WorkDoneAt != null,
                q.Movements.Any(m => inbound.Contains(m.Type) || m.Type == MovementType.WorkOnSite) || q.Wheels.Any(),
                q.ExpectedWheels, q.Wheels.Count(),
                q.Movements.Sum(m => inbound.Contains(m.Type) ? m.TireCount : outbound.Contains(m.Type) ? -m.TireCount : 0),
                q.Movements.Count(),
                q.Appointments.Where(a => a.Status == AppointmentStatus.Scheduled || a.Status == AppointmentStatus.Confirmed)
                    .OrderBy(a => a.ScheduledAt).Select(a => (DateTime?)a.ScheduledAt).FirstOrDefault()))
            .ToListAsync();
        return new FieldHomeDto(appointments, jobs.Select(j => j with
        {
            Code = SalesQueries.QuoteCode(j.Number),
            Stage = JobStages.Of(j.Status, j.Fulfillment, j.TiresReceived, j.WorkDone, j.TiresWithKimco),
        }).ToList());
    }
}

[ApiController]
[Route("api/reports")]
public class ReportsController(KimcoDbContext db) : ControllerBase
{
    private static readonly QuoteStatus[] Won = [QuoteStatus.Approved, QuoteStatus.InProgress, QuoteStatus.Completed];

    /// <summary>Per-client totals. Dates filter by quote issue date (amounts) and work date (wheels).</summary>
    [HttpGet("clients")]
    [HasPermission(Permissions.ReportsView)]
    public async Task<List<ClientReportRow>> Clients(DateTime? from, DateTime? to)
    {
        var start = from ?? DateTime.MinValue;
        var end = to ?? DateTime.MaxValue;
        var rows = await db.Clients.AsNoTracking()
            .Select(c => new ClientReportRow(
                c.Id, c.TradeName ?? c.Name, c.TaxId,
                db.Quotes.Count(q => q.ClientId == c.Id && q.IssueDate >= start && q.IssueDate < end),
                db.Quotes.Count(q => q.ClientId == c.Id && Won.Contains(q.Status) && q.IssueDate >= start && q.IssueDate < end),
                db.Quotes.Where(q => q.ClientId == c.Id && Won.Contains(q.Status) && q.IssueDate >= start && q.IssueDate < end).Sum(q => (decimal?)q.Total) ?? 0,
                db.Quotes.Where(q => q.ClientId == c.Id && q.Status == QuoteStatus.Completed && q.InvoiceDate >= start && q.InvoiceDate < end).Sum(q => q.InvoiceAmount) ?? 0,
                db.WheelRecords.Count(w => w.ClientId == c.Id && w.WorkedAt >= start && w.WorkedAt < end),
                db.Vehicles.Count(v => v.ClientId == c.Id),
                db.WheelRecords.Where(w => w.ClientId == c.Id).Max(w => (DateTime?)w.WorkedAt)))
            .ToListAsync();
        return rows.Where(r => r.Quotes > 0 || r.WheelsDone > 0)
            .OrderByDescending(r => r.InvoicedAmount).ThenByDescending(r => r.WheelsDone).ToList();
    }
}
