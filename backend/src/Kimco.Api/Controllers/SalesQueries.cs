using System.Security.Claims;
using Kimco.Api.Auth;
using Kimco.Api.Contracts;
using Kimco.Api.Infrastructure;
using Kimco.Domain.Crm;
using Kimco.Domain.Sales;
using Kimco.Domain.Users;
using Kimco.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;

namespace Kimco.Api.Controllers;

/// <summary>Shared visibility rules and mappings for quotes, work records and the schedule.</summary>
public static class SalesQueries
{
    public static string QuoteCode(int number) => $"COT-{number:D6}";

    public static readonly MovementType[] Inbound = [MovementType.PickupAtClient, MovementType.ReceivedAtWorkshop];
    public static readonly MovementType[] Outbound = [MovementType.DeliveredToClient, MovementType.CollectedAtWorkshop];

    /// <summary>Same rule as the CRM: without crm.viewall you see your own quotes (and unowned ones).</summary>
    public static IQueryable<Quote> VisibleTo(this IQueryable<Quote> q, ClaimsPrincipal user)
    {
        if (user.HasPermission(Permissions.CrmViewAll)) return q;
        var me = user.GetUserId();
        return q.Where(x => x.OwnerId == null || x.OwnerId == me);
    }

    public static bool CanSeeWork(this ClaimsPrincipal user) =>
        user.HasPermission(Permissions.QuotesView) || user.HasPermission(Permissions.FieldWork);

    public static bool CanSeeSchedule(this ClaimsPrincipal user) =>
        user.HasPermission(Permissions.ScheduleView) || user.HasPermission(Permissions.FieldWork);

    /// <summary>Statuses in which wheels and movements can be registered.</summary>
    public static bool AcceptsWork(this QuoteStatus s) => s is QuoteStatus.Approved or QuoteStatus.InProgress;

    public static async Task<List<QuoteListItemDto>> ToListItemsAsync(this IQueryable<Quote> q, CancellationToken ct = default)
    {
        var inbound = Inbound;
        var outbound = Outbound;
        var rows = await q.Select(x => new
            {
                Item = new QuoteListItemDto(
                    x.Id, x.Number, "", x.ClientId, x.Client.TradeName ?? x.Client.Name, x.Title, x.Status, x.IssueDate,
                    x.ValidUntil, x.Total, x.ExpectedWheels, x.Wheels.Count(),
                    x.Owner == null ? null : new UserRefDto(x.Owner.Id, x.Owner.FullName),
                    x.InvoiceNumber,
                    x.Appointments.Where(a => a.Status == AppointmentStatus.Scheduled || a.Status == AppointmentStatus.Confirmed)
                        .OrderBy(a => a.ScheduledAt).Select(a => (DateTime?)a.ScheduledAt).FirstOrDefault(),
                    null),
                x.Fulfillment,
                WorkDone = x.WorkDoneAt != null,
                BatchCount = x.Batches.Count(),
                Received = x.Movements.Any(m => inbound.Contains(m.Type) || m.Type == MovementType.WorkOnSite) || x.Wheels.Any(),
                WithKimco = x.Movements.Sum(m => inbound.Contains(m.Type) ? m.TireCount : outbound.Contains(m.Type) ? -m.TireCount : 0),
            })
            .ToListAsync(ct);
        return rows.Select(r => r.Item with
        {
            Code = QuoteCode(r.Item.Number),
            Stage = JobStages.Of(r.Item.Status, r.Fulfillment, r.Received, r.WorkDone, r.WithKimco),
            BatchCount = r.BatchCount,
        }).ToList();
    }

    /// <summary>Tires currently held by Kimco for a job: received minus returned.</summary>
    public static Task<int> TiresWithKimcoAsync(this KimcoDbContext db, Guid quoteId) =>
        db.TireMovements.Where(m => m.QuoteId == quoteId)
            .SumAsync(m => Inbound.Contains(m.Type) ? m.TireCount : Outbound.Contains(m.Type) ? -m.TireCount : 0);

    /// <summary>Tire counts of a job and its stage (see JobStages).</summary>
    public static async Task<(int Received, int Delivered, JobStage? Stage)> JobStateAsync(this KimcoDbContext db, Quote q)
    {
        var moves = await db.TireMovements.Where(m => m.QuoteId == q.Id).Select(m => new { m.Type, m.TireCount }).ToListAsync();
        var received = moves.Where(m => Inbound.Contains(m.Type)).Sum(m => m.TireCount);
        var delivered = moves.Where(m => Outbound.Contains(m.Type)).Sum(m => m.TireCount);
        var started = moves.Any(m => Inbound.Contains(m.Type) || m.Type == MovementType.WorkOnSite)
            || await db.WheelRecords.AnyAsync(w => w.QuoteId == q.Id);
        return (received, delivered, JobStages.Of(q.Status, q.Fulfillment, started, q.WorkDoneAt != null, received - delivered));
    }

    public static IQueryable<AppointmentDto> ToDtos(this IQueryable<Appointment> q) => q.Select(a => new AppointmentDto(
        a.Id, a.Type, a.Status, a.ClientId, a.Client.TradeName ?? a.Client.Name, a.QuoteId,
        a.Quote != null ? "COT-" + a.Quote.Number : null,
        a.ScheduledAt, a.DurationMinutes, a.Address, a.ContactName, a.ContactPhone, a.ExpectedTires, a.Notes,
        a.AssignedTo == null ? null : new UserRefDto(a.AssignedTo.Id, a.AssignedTo.FullName), a.DoneAt));

    /// <summary>"COT-12" from SQL → "COT-000012" (SQL can't zero-pad portably, so it's fixed up in memory).</summary>
    public static List<AppointmentDto> WithCodes(this List<AppointmentDto> list) =>
        list.Select(a => a.QuoteCode is { } c && int.TryParse(c[4..], out var n) ? a with { QuoteCode = QuoteCode(n) } : a).ToList();

    public static ProductDto ToDto(this Product p) =>
        new(p.Id, p.Code, p.Name, p.Description, p.Unit, p.UnitPrice, p.CountsWheels, p.WheelsPerUnit, p.IsActive);

    public static VehicleDto ToDto(this Vehicle v, int wheelsDone) =>
        new(v.Id, v.ClientId, v.Plate, v.Type, v.Brand, v.Model, v.Year, v.WheelCount, v.Notes, wheelsDone);

    public static ClientRefDto ToRef(this Client c) =>
        new(c.Id, c.Name, c.TradeName, c.TaxId, c.Address, c.City, c.Email, c.Phone);

    public static PhotoDto ToDto(this StoredFile f, FileUrlSigner signer) => new(f.Id, signer.Url(f.Id), f.FileName, f.CreatedAt);

    public static WheelRecordDto ToDto(this WheelRecord w, FileUrlSigner signer) => new(
        w.Id, w.QuoteId, w.VehicleId, w.Plate, w.Position, w.TireBrand, w.TireSize, w.Serial, w.ProductId, w.Product?.Name,
        w.ProductQuantity, w.Notes, w.WorkedAt, new UserRefDto(w.WorkedBy.Id, w.WorkedBy.FullName),
        w.Photos.OrderBy(p => p.CreatedAt).Select(p => p.ToDto(signer)).ToList(), w.WorkBatchId);

    public static MovementDto ToDto(this TireMovement m, FileUrlSigner signer) => new(
        m.Id, m.QuoteId, m.Type, m.OccurredAt, m.TireCount, m.Location, m.CounterpartName, m.CounterpartId, m.Notes,
        new UserRefDto(m.RegisteredBy.Id, m.RegisteredBy.FullName), m.AppointmentId,
        m.Photos.OrderBy(p => p.CreatedAt).Select(p => p.ToDto(signer)).ToList());

    public static IQueryable<WheelRecord> WithDetails(this IQueryable<WheelRecord> q) =>
        q.Include(w => w.Photos).Include(w => w.Product).Include(w => w.WorkedBy);

    public static IQueryable<TireMovement> WithDetails(this IQueryable<TireMovement> q) =>
        q.Include(m => m.Photos).Include(m => m.RegisteredBy);

    /// <summary>Adds a timeline entry on the quote (and therefore on its client).</summary>
    public static void LogQuoteActivity(this KimcoDbContext db, Quote q, Guid userId, string subject, string? body = null,
        ActivityType type = ActivityType.StatusChange) =>
        db.Activities.Add(new Activity
        {
            QuoteId = q.Id, ClientId = q.ClientId, Type = type, AuthorId = userId, Subject = subject, Body = body ?? "",
        });
}
