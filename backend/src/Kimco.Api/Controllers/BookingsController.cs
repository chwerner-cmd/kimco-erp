using Kimco.Api.Auth;
using Kimco.Api.Integrations;
using Kimco.Domain.Crm;
using Kimco.Domain.Sales;
using Kimco.Domain.Users;
using Kimco.Infrastructure.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Kimco.Api.Controllers;

/// <summary>Back office for the website's time requests: list, confirm (creates client + appointment) and reject.</summary>
[ApiController]
[Route("api/bookings")]
[Authorize]
public class BookingsController(KimcoDbContext db, BookingAgenda agenda) : ControllerBase
{
    public record BookingDto(
        Guid Id, string Code, string Status, string Service, bool IsCompany,
        string VehicleType, int VehicleCount, int Tires, string? TireSize, string? Plate,
        DateTime? RequestedStart, string? PreferredDate, string? PreferredWindow, int DurationMinutes,
        string FullName, string? Email, string Phone, string? Company, string? CompanyTaxId, string? Commune, string? Notes,
        string? SourceDetail, DateTime CreatedAt,
        Guid? LeadId, Guid? ClientId, string? ClientName, Guid? AppointmentId, DateTime? AppointmentAt,
        string? ReviewedBy, DateTime? ReviewedAt, string? ReviewNote);

    [HttpGet]
    [HasPermission(Permissions.ScheduleView)]
    public async Task<List<BookingDto>> List(string? status = "pending", int take = 200)
    {
        var q = db.BookingRequests.AsNoTracking();
        if (Enum.TryParse<BookingStatus>(status, true, out var st)) q = q.Where(b => b.Status == st);
        return await q.OrderBy(b => b.Status).ThenByDescending(b => b.CreatedAt).Take(Math.Clamp(take, 1, 500))
            .Select(b => new BookingDto(
                b.Id, b.Code, b.Status.ToString(), b.Service.ToString(), b.IsCompany,
                b.VehicleType, b.VehicleCount, b.Tires, b.TireSize, b.Plate,
                b.RequestedStart, b.PreferredDate == null ? null : b.PreferredDate.Value.ToString("yyyy-MM-dd"), b.PreferredWindow, b.DurationMinutes,
                b.FullName, b.Email, b.Phone, b.Company, b.CompanyTaxId, b.Commune, b.Notes,
                b.SourceDetail, b.CreatedAt,
                b.LeadId, b.ClientId, b.Client != null ? b.Client.Name : null, b.AppointmentId,
                b.Appointment != null ? b.Appointment.ScheduledAt : null,
                b.ReviewedBy != null ? b.ReviewedBy.FullName : null, b.ReviewedAt, b.ReviewNote))
            .ToListAsync();
    }

    [HttpGet("pending-count")]
    [HasPermission(Permissions.ScheduleView)]
    public async Task<int> PendingCount() => await db.BookingRequests.CountAsync(b => b.Status == BookingStatus.Pending);

    public record ConfirmBookingRequest(
        DateTime ScheduledAt, int? DurationMinutes, Guid? ClientId, Guid? AssignedToId, string? Address, string? Note);

    /// <summary>
    /// Confirms a request: uses the given client (or creates one from the request), creates the appointment
    /// and links everything to the CRM lead.
    /// </summary>
    [HttpPost("{id:guid}/confirm")]
    [HasPermission(Permissions.ScheduleManage)]
    public async Task<IActionResult> Confirm(Guid id, ConfirmBookingRequest req)
    {
        var b = await db.BookingRequests.Include(x => x.Lead).FirstOrDefaultAsync(x => x.Id == id);
        if (b is null) return NotFound();
        if (b.Status != BookingStatus.Pending) return Problem(statusCode: 409, title: "La solicitud ya fue revisada.");
        if (req.AssignedToId is { } uid && !await db.Users.AnyAsync(u => u.Id == uid && u.IsActive))
            return Problem(statusCode: 400, title: "El responsable no existe o está inactivo.");

        Client? client;
        if (req.ClientId is { } cid)
        {
            client = await db.Clients.FirstOrDefaultAsync(c => c.Id == cid);
            if (client is null) return Problem(statusCode: 400, title: "El cliente no existe.");
        }
        else
        {
            client = new Client
            {
                Name = b.IsCompany && b.Company is not null ? b.Company : b.FullName,
                TaxId = b.CompanyTaxId,
                Email = b.Email,
                Phone = b.Phone,
                City = b.Commune,
                Industry = b.IsCompany ? null : "Particular",
                Origin = LeadSource.Web,
                Status = ClientStatus.Prospect,
                OwnerId = User.GetUserId(),
                Contacts = [new ClientContact { FullName = b.FullName, Email = b.Email, Phone = b.Phone, IsPrimary = true }],
            };
            db.Clients.Add(client);
        }

        var appt = new Appointment
        {
            Type = b.Service == BookingService.FleetEvaluation ? AppointmentType.Visit : AppointmentType.WorkshopDropOff,
            Status = AppointmentStatus.Confirmed,
            ClientId = client.Id,
            ScheduledAt = req.ScheduledAt.Kind == DateTimeKind.Utc ? req.ScheduledAt : req.ScheduledAt.ToUniversalTime(),
            DurationMinutes = Math.Clamp(req.DurationMinutes ?? b.DurationMinutes, 5, 24 * 60),
            Address = req.Address.Clean(),
            ContactName = b.FullName,
            ContactPhone = b.Phone,
            ExpectedTires = b.Tires,
            Notes = Cut($"Web {b.Code} · {PublicBookingsController.ServiceLabel(b.Service)} · {b.VehicleType}"
                + (b.TireSize is null ? "" : $" · {b.TireSize}") + (b.Plate is null ? "" : $" · {b.Plate}")
                + (b.Notes is null ? "" : $"\n{b.Notes}") + (req.Note.Clean() is { } n ? $"\n{n}" : ""), 2000),
            AssignedToId = req.AssignedToId,
            CreatedById = User.GetUserId(),
        };
        db.Appointments.Add(appt);

        b.Status = BookingStatus.Confirmed;
        b.ClientId = client.Id;
        b.AppointmentId = appt.Id;
        b.ReviewedById = User.GetUserId();
        b.ReviewedAt = DateTime.UtcNow;
        b.ReviewNote = Cut(req.Note.Clean(), 500);
        b.UpdatedAt = DateTime.UtcNow;

        if (b.Lead is { } lead)
        {
            lead.ClientId ??= client.Id;
            if (lead.Status is LeadStatus.New or LeadStatus.Contacted or LeadStatus.Qualified) lead.Status = LeadStatus.Converted;
            lead.UpdatedAt = DateTime.UtcNow;
            var local = TimeZoneInfo.ConvertTimeFromUtc(appt.ScheduledAt, agenda.Zone);
            db.Activities.Add(new Activity
            {
                LeadId = lead.Id, Type = ActivityType.StatusChange, AuthorId = User.GetUserId(),
                Subject = $"Hora confirmada {b.Code}", Body = $"Agendada para el {local:dd-MM-yyyy HH:mm}.",
            });
        }

        await db.SaveChangesAsync();
        return Ok(new { appointmentId = appt.Id, clientId = client.Id });
    }

    public record RejectBookingRequest(string? Note);

    [HttpPost("{id:guid}/reject")]
    [HasPermission(Permissions.ScheduleManage)]
    public async Task<IActionResult> Reject(Guid id, RejectBookingRequest req)
    {
        var b = await db.BookingRequests.FirstOrDefaultAsync(x => x.Id == id);
        if (b is null) return NotFound();
        if (b.Status != BookingStatus.Pending) return Problem(statusCode: 409, title: "La solicitud ya fue revisada.");
        b.Status = BookingStatus.Rejected;
        b.ReviewedById = User.GetUserId();
        b.ReviewedAt = DateTime.UtcNow;
        b.ReviewNote = Cut(req.Note.Clean(), 500);
        b.UpdatedAt = DateTime.UtcNow;
        if (b.LeadId is { } lid)
            db.Activities.Add(new Activity
            {
                LeadId = lid, Type = ActivityType.Note, AuthorId = User.GetUserId(),
                Subject = $"Solicitud de hora {b.Code} rechazada", Body = b.ReviewNote ?? "",
            });
        await db.SaveChangesAsync();
        return NoContent();
    }

    private static string? Cut(string? s, int max) => s is null ? null : s.Length <= max ? s : s[..max];
}
