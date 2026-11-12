using System.Security.Claims;
using Kimco.Api.Auth;
using Kimco.Api.Contracts;
using Kimco.Domain.Crm;
using Kimco.Domain.Users;

namespace Kimco.Api.Controllers;

/// <summary>Shared visibility rules and mappings for the CRM controllers.</summary>
public static class CrmQueries
{
    public static IQueryable<Lead> VisibleTo(this IQueryable<Lead> q, ClaimsPrincipal user)
    {
        if (user.HasPermission(Permissions.CrmViewAll)) return q;
        var me = user.GetUserId();
        return q.Where(l => l.AssignedToId == null || l.AssignedToId == me);
    }

    public static IQueryable<Client> VisibleTo(this IQueryable<Client> q, ClaimsPrincipal user)
    {
        if (user.HasPermission(Permissions.CrmViewAll)) return q;
        var me = user.GetUserId();
        return q.Where(c => c.OwnerId == null || c.OwnerId == me);
    }

    public static IQueryable<FollowUp> VisibleTo(this IQueryable<FollowUp> q, ClaimsPrincipal user)
    {
        if (user.HasPermission(Permissions.CrmViewAll)) return q;
        var me = user.GetUserId();
        return q.Where(f => f.AssignedToId == me);
    }

    public static IQueryable<LeadListItemDto> ToListItems(this IQueryable<Lead> q) => q.Select(l => new LeadListItemDto(
        l.Id, l.FullName, l.Email, l.Phone, l.Company, l.Subject, l.Source, l.Status,
        l.AssignedTo == null ? null : new UserRefDto(l.AssignedTo.Id, l.AssignedTo.FullName),
        l.CreatedAt,
        l.FollowUps.Where(f => f.Status == FollowUpStatus.Pending).OrderBy(f => f.DueAt).Select(f => (DateTime?)f.DueAt).FirstOrDefault()));

    public static IQueryable<FollowUpDto> ToDtos(this IQueryable<FollowUp> q) => q.Select(f => new FollowUpDto(
        f.Id, f.Title, f.Notes, f.DueAt, f.Priority, f.Status, f.CompletedAt, f.Outcome,
        new UserRefDto(f.AssignedTo.Id, f.AssignedTo.FullName),
        f.LeadId, f.ClientId,
        f.Client != null ? (f.Client.TradeName ?? f.Client.Name) : f.Lead != null ? f.Lead.FullName : null,
        f.QuoteId, f.Quote != null ? f.Quote.Number : null,
        // Company and person shown together on the agenda: a converted lead keeps its person and gains its client.
        f.Client != null ? (f.Client.TradeName ?? f.Client.Name)
            : f.Lead != null ? (f.Lead.Client != null ? (f.Lead.Client.TradeName ?? f.Lead.Client.Name) : f.Lead.Company) : null,
        f.Quote != null && f.Quote.Contact != null ? f.Quote.Contact.FullName
            : f.Lead != null ? f.Lead.FullName
            : f.Client != null ? f.Client.Contacts.OrderByDescending(c => c.IsPrimary).ThenBy(c => c.FullName).Select(c => c.FullName).FirstOrDefault() : null,
        f.Quote != null && f.Quote.Contact != null ? f.Quote.Contact.Phone
            : f.Lead != null ? f.Lead.Phone
            : f.Client != null ? (f.Client.Contacts.OrderByDescending(c => c.IsPrimary).ThenBy(c => c.FullName).Select(c => c.Phone).FirstOrDefault() ?? f.Client.Phone) : null));

    public static IQueryable<ActivityDto> ToDtos(this IQueryable<Activity> q) => q.Select(a => new ActivityDto(
        a.Id, a.Type, a.Subject, a.Body, a.OccurredAt, a.Author == null ? null : new UserRefDto(a.Author.Id, a.Author.FullName),
        a.Contact != null ? a.Contact.FullName : null,
        a.QuoteId, a.Quote != null ? a.Quote.Number : null));

    public static FollowUp NewFollowUp(NewFollowUpRequest req, Guid currentUser) => new()
    {
        Title = req.Title.Trim(),
        Notes = req.Notes,
        DueAt = req.DueAt,
        Priority = req.Priority,
        AssignedToId = req.AssignedToId ?? currentUser,
        CreatedById = currentUser,
    };

    public static string? Clean(this string? s) => string.IsNullOrWhiteSpace(s) ? null : s.Trim();
}
