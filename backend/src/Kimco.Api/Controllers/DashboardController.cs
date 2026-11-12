using Kimco.Api.Auth;
using Kimco.Api.Contracts;
using Kimco.Domain.Crm;
using Kimco.Domain.Sales;
using Kimco.Infrastructure.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Kimco.Api.Controllers;

[ApiController]
[Route("api/dashboard")]
[Authorize]
public class DashboardController(KimcoDbContext db) : ControllerBase
{
    /// <param name="tzOffsetMinutes">Browser's offset (JS getTimezoneOffset) so "today" matches the user's day.</param>
    [HttpGet]
    public async Task<DashboardDto> Get(int tzOffsetMinutes = 0)
    {
        var me = User.GetUserId();
        var now = DateTime.UtcNow;
        var localNow = now.AddMinutes(-tzOffsetMinutes);
        var todayStart = localNow.Date.AddMinutes(tzOffsetMinutes);
        var tomorrowStart = todayStart.AddDays(1);
        var monthStart = new DateTime(localNow.Year, localNow.Month, 1, 0, 0, 0, DateTimeKind.Utc).AddMinutes(tzOffsetMinutes);

        var leads = db.Leads.AsNoTracking().VisibleTo(User);
        var clients = db.Clients.AsNoTracking().VisibleTo(User);
        var quotes = db.Quotes.AsNoTracking().VisibleTo(User);
        var myFollowUps = db.FollowUps.AsNoTracking()
            .Where(f => f.AssignedToId == me && f.Status == FollowUpStatus.Pending);

        return new DashboardDto(
            NewLeads: await leads.CountAsync(l => l.Status == LeadStatus.New),
            OpenLeads: await leads.CountAsync(l => l.Status == LeadStatus.Contacted || l.Status == LeadStatus.Qualified),
            OverdueFollowUps: await myFollowUps.CountAsync(f => f.DueAt < todayStart),
            TodayFollowUps: await myFollowUps.CountAsync(f => f.DueAt >= todayStart && f.DueAt < tomorrowStart),
            ActiveClients: await clients.CountAsync(c => c.Status == ClientStatus.Active),
            Prospects: await clients.CountAsync(c => c.Status == ClientStatus.Prospect),
            VisitsThisMonth: await db.Activities.CountAsync(a => a.AuthorId == me && a.Type == ActivityType.Visit && a.OccurredAt >= monthStart),
            Agenda: await myFollowUps.Where(f => f.DueAt < tomorrowStart.AddDays(6)).OrderBy(f => f.DueAt).Take(12).ToDtos().ToListAsync(),
            RecentLeads: await leads.Where(l => l.Status == LeadStatus.New).OrderByDescending(l => l.CreatedAt).Take(6).ToListItems().ToListAsync(),
            QuotesPending: await quotes.CountAsync(q => q.Status == QuoteStatus.Draft || q.Status == QuoteStatus.Sent),
            JobsInProgress: await quotes.CountAsync(q => q.Status == QuoteStatus.Approved || q.Status == QuoteStatus.InProgress),
            AppointmentsToday: await db.Appointments.CountAsync(a => a.ScheduledAt >= todayStart && a.ScheduledAt < tomorrowStart
                && (a.Status == AppointmentStatus.Scheduled || a.Status == AppointmentStatus.Confirmed)));
    }
}
