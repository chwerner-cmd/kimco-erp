using Kimco.Domain.Crm;
using Kimco.Domain.Sales;
using Kimco.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Kimco.Api.Integrations;

/// <summary>
/// Computes the free workshop slots offered on the website. A slot is busy when it overlaps
/// workshop appointments (Scheduled/Confirmed) or web requests still pending with an exact time.
/// </summary>
public class BookingAgenda(KimcoDbContext db, IOptions<WebBookingOptions> options)
{
    private readonly WebBookingOptions _o = options.Value;

    public TimeZoneInfo Zone { get; } = ResolveZone(options.Value.TimeZone);

    private static TimeZoneInfo ResolveZone(string id)
    {
        try { return TimeZoneInfo.FindSystemTimeZoneById(id); }
        catch (TimeZoneNotFoundException) { return TimeZoneInfo.FindSystemTimeZoneById("Pacific SA Standard Time"); }
    }

    public int DurationFor(BookingService service, int tires) => service switch
    {
        BookingService.Workshop => Math.Max(_o.SlotMinutes, (int)Math.Ceiling(Math.Max(1, tires) / 4.0) * _o.MinutesPer4Tires),
        BookingService.TireDropOff => _o.DropOffMinutes,
        _ => _o.EvaluationMinutes,
    };

    public bool CanBookOnline(BookingService service, int tires) =>
        _o.OnlineSlots && DurationFor(service, tires) <= _o.MaxOnlineMinutes;

    public record Slot(DateTime StartUtc, DateTime EndUtc);

    /// <summary>Free slots per local day, starting at <paramref name="fromLocal"/>.</summary>
    public async Task<List<(DateOnly Day, List<Slot> Slots)>> FreeSlotsAsync(
        BookingService service, int tires, DateOnly fromLocal, int days, Guid? ignoreBookingId = null)
    {
        var result = new List<(DateOnly, List<Slot>)>();
        if (!CanBookOnline(service, tires)) return result;

        var nowUtc = DateTime.UtcNow;
        var todayLocal = DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(nowUtc, Zone));
        if (fromLocal < todayLocal) fromLocal = todayLocal;
        var lastLocal = todayLocal.AddDays(_o.MaxDaysAhead);
        var toLocal = fromLocal.AddDays(Math.Clamp(days, 1, 31));
        if (toLocal > lastLocal) toLocal = lastLocal;
        if (toLocal <= fromLocal) return result;

        var minutes = DurationFor(service, tires);
        var earliest = nowUtc.AddHours(_o.MinNoticeHours);
        var rangeStart = ToUtc(fromLocal, TimeOnly.MinValue);
        var rangeEnd = ToUtc(toLocal, TimeOnly.MinValue);
        var busy = await BusyAsync(rangeStart.AddHours(-12), rangeEnd.AddHours(12), ignoreBookingId);
        var closed = _o.ClosedDates.Select(d => DateOnly.TryParse(d, out var x) ? x : (DateOnly?)null)
            .Where(d => d is not null).Select(d => d!.Value).ToHashSet();

        for (var day = fromLocal; day < toLocal; day = day.AddDays(1))
        {
            if (closed.Contains(day)) continue;
            var slots = new List<Slot>();
            foreach (var (open, close) in Ranges(day.DayOfWeek))
            {
                var step = TimeSpan.FromMinutes(Math.Max(5, _o.SlotMinutes));
                var length = TimeSpan.FromMinutes(minutes);
                for (var t = open.ToTimeSpan(); t + length <= close.ToTimeSpan(); t += step)
                {
                    var s = ToUtc(day, TimeOnly.FromTimeSpan(t));
                    var e = s.AddMinutes(minutes);
                    if (s < earliest) continue;
                    if (Fits(busy, s, e)) slots.Add(new Slot(s, e));
                }
            }
            if (slots.Count > 0) result.Add((day, slots));
        }
        return result;
    }

    /// <summary>True if the exact slot is still offered (used when the website posts a chosen time).</summary>
    public async Task<bool> IsFreeAsync(BookingService service, int tires, DateTime startUtc)
    {
        var day = DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(startUtc, Zone));
        var free = await FreeSlotsAsync(service, tires, day, 1);
        return free.SelectMany(d => d.Slots).Any(s => s.StartUtc == startUtc);
    }

    private bool Fits(List<(DateTime S, DateTime E)> busy, DateTime s, DateTime e)
    {
        // Peak overlap inside [s, e) must stay below the number of bays.
        var points = busy.Where(b => b.S < e && b.E > s)
            .SelectMany(b => new[] { (T: b.S < s ? s : b.S, D: 1), (T: b.E > e ? e : b.E, D: -1) })
            .OrderBy(p => p.T).ThenBy(p => p.D);
        var level = 0;
        foreach (var p in points)
        {
            level += p.D;
            if (level >= _o.Bays) return false;
        }
        return true;
    }

    private async Task<List<(DateTime S, DateTime E)>> BusyAsync(DateTime fromUtc, DateTime toUtc, Guid? ignoreBookingId)
    {
        var appts = await db.Appointments.AsNoTracking()
            .Where(a => a.Type == AppointmentType.WorkshopDropOff
                && (a.Status == AppointmentStatus.Scheduled || a.Status == AppointmentStatus.Confirmed)
                && a.ScheduledAt < toUtc && a.ScheduledAt >= fromUtc.AddDays(-1))
            .Select(a => new { a.ScheduledAt, a.DurationMinutes })
            .ToListAsync();
        var pending = await db.BookingRequests.AsNoTracking()
            .Where(b => b.Status == BookingStatus.Pending && b.RequestedStart != null
                && b.RequestedStart < toUtc && b.RequestedStart >= fromUtc.AddDays(-1)
                && (ignoreBookingId == null || b.Id != ignoreBookingId))
            .Select(b => new { Start = b.RequestedStart!.Value, b.DurationMinutes })
            .ToListAsync();
        return appts.Select(a => (a.ScheduledAt, a.ScheduledAt.AddMinutes(Math.Max(1, a.DurationMinutes))))
            .Concat(pending.Select(p => (p.Start, p.Start.AddMinutes(Math.Max(1, p.DurationMinutes)))))
            .Where(x => x.Item2 > fromUtc)
            .ToList();
    }

    private IEnumerable<(TimeOnly Open, TimeOnly Close)> Ranges(DayOfWeek dow)
    {
        if (!_o.Hours.TryGetValue(dow.ToString(), out var spec) || string.IsNullOrWhiteSpace(spec)) yield break;
        foreach (var part in spec.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            var bits = part.Split('-', StringSplitOptions.TrimEntries);
            if (bits.Length == 2 && TimeOnly.TryParse(bits[0], out var a) && TimeOnly.TryParse(bits[1], out var b) && b > a)
                yield return (a, b);
        }
    }

    public DateTime ToUtc(DateOnly day, TimeOnly time)
    {
        var local = DateTime.SpecifyKind(day.ToDateTime(time), DateTimeKind.Unspecified);
        // Times skipped by a DST change are moved forward one hour.
        if (Zone.IsInvalidTime(local)) local = local.AddHours(1);
        return TimeZoneInfo.ConvertTimeToUtc(local, Zone);
    }
}
