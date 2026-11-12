using System.ComponentModel.DataAnnotations;
using Kimco.Domain.Crm;

namespace Kimco.Api.Contracts;

public record UserRefDto(Guid Id, string FullName);

// ---------- Leads ----------

public record LeadListItemDto(Guid Id, string FullName, string? Email, string? Phone, string? Company, string? Subject,
    LeadSource Source, LeadStatus Status, UserRefDto? AssignedTo, DateTime CreatedAt, DateTime? NextFollowUpAt);

public record LeadDetailDto(Guid Id, string FullName, string? Email, string? Phone, string? Company, string? Subject,
    string? Message, LeadSource Source, string? SourceDetail, LeadStatus Status, UserRefDto? AssignedTo,
    Guid? ClientId, string? ClientName, DateTime CreatedAt,
    IReadOnlyList<ActivityDto> Activities, IReadOnlyList<FollowUpDto> FollowUps);

public record SaveLeadRequest(
    [Required, MaxLength(120)] string FullName,
    [EmailAddress, MaxLength(160)] string? Email,
    [MaxLength(40)] string? Phone,
    [MaxLength(160)] string? Company,
    [MaxLength(200)] string? Subject,
    [MaxLength(4000)] string? Message,
    LeadSource Source,
    [MaxLength(200)] string? SourceDetail,
    Guid? AssignedToId);

public record ChangeLeadStatusRequest(LeadStatus Status, [MaxLength(1000)] string? Comment);

public record AssignRequest(Guid? UserId);

/// <summary>Convert a lead: link it to an existing client, or create a new one from its data.</summary>
public record ConvertLeadRequest(Guid? ExistingClientId, [MaxLength(160)] string? ClientName, [MaxLength(20)] string? TaxId);

/// <summary>
/// Public web form payload, accepted as JSON or as a classic HTML form post. Validated by hand in
/// PublicLeadsController so plain HTML forms get a friendly response instead of a ProblemDetails body.
/// "Website" is a honeypot: real users never fill it.
/// </summary>
public class WebLeadRequest
{
    public string? Name { get; set; }
    public string? Email { get; set; }
    public string? Phone { get; set; }
    public string? Company { get; set; }
    public string? Subject { get; set; }
    public string? Message { get; set; }
    /// <summary>Page the form was sent from (e.g. /contacto).</summary>
    public string? Page { get; set; }
    public string? UtmSource { get; set; }
    public string? UtmMedium { get; set; }
    public string? UtmCampaign { get; set; }
    public string? Website { get; set; }
}

// ---------- Clients ----------

public record ClientListItemDto(Guid Id, string Name, string? TradeName, string? TaxId, string? Industry, string? City,
    ClientStatus Status, LeadSource Origin, UserRefDto? Owner, string? PrimaryContact, DateTime CreatedAt,
    DateTime? LastActivityAt, DateTime? NextFollowUpAt);

public record ContactDto(Guid Id, string FullName, string? Position, string? Email, string? Phone, bool IsPrimary);

public record ClientDetailDto(Guid Id, string Name, string? TradeName, string? TaxId, string? Industry, string? Email,
    string? Phone, string? Website, string? Address, string? City, string? Region, string? Notes,
    ClientStatus Status, LeadSource Origin, UserRefDto? Owner, DateTime CreatedAt,
    IReadOnlyList<ContactDto> Contacts, IReadOnlyList<ActivityDto> Activities, IReadOnlyList<FollowUpDto> FollowUps);

public record SaveClientRequest(
    [Required, MaxLength(160)] string Name,
    [MaxLength(160)] string? TradeName,
    [MaxLength(20)] string? TaxId,
    [MaxLength(80)] string? Industry,
    [EmailAddress, MaxLength(160)] string? Email,
    [MaxLength(40)] string? Phone,
    [MaxLength(200)] string? Website,
    [MaxLength(200)] string? Address,
    [MaxLength(80)] string? City,
    [MaxLength(80)] string? Region,
    [MaxLength(4000)] string? Notes,
    ClientStatus Status,
    LeadSource Origin,
    Guid? OwnerId);

public record SaveContactRequest(
    [Required, MaxLength(120)] string FullName,
    [MaxLength(80)] string? Position,
    [EmailAddress, MaxLength(160)] string? Email,
    [MaxLength(40)] string? Phone,
    bool IsPrimary);

/// <summary>
/// One-shot "Registrar visita": picks or creates the client, adds contacts, logs the visit
/// and optionally schedules the next follow-up.
/// </summary>
public record RegisterVisitRequest(
    Guid? ClientId,
    SaveClientRequest? NewClient,
    IReadOnlyList<SaveContactRequest>? NewContacts,
    DateTime VisitedAt,
    [MaxLength(200)] string? Subject,
    [Required, MaxLength(8000)] string Notes,
    bool RequiresFollowUp,
    NewFollowUpRequest? FollowUp);

// ---------- Activities & follow-ups ----------

public record ActivityDto(Guid Id, ActivityType Type, string? Subject, string Body, DateTime OccurredAt, UserRefDto? Author,
    string? ContactName, Guid? QuoteId, int? QuoteNumber);

public record CreateActivityRequest(
    ActivityType Type,
    [MaxLength(200)] string? Subject,
    [Required, MaxLength(8000)] string Body,
    DateTime? OccurredAt,
    Guid? ContactId);

public record FollowUpDto(Guid Id, string Title, string? Notes, DateTime DueAt, Priority Priority, FollowUpStatus Status,
    DateTime? CompletedAt, string? Outcome, UserRefDto AssignedTo,
    Guid? LeadId, Guid? ClientId, string? RelatedName, Guid? QuoteId, int? QuoteNumber,
    string? CompanyName, string? ContactName, string? ContactPhone);

public record NewFollowUpRequest(
    [Required, MaxLength(200)] string Title,
    [MaxLength(4000)] string? Notes,
    DateTime DueAt,
    Priority Priority,
    Guid? AssignedToId);

public record CreateFollowUpRequest(
    [Required, MaxLength(200)] string Title,
    [MaxLength(4000)] string? Notes,
    DateTime DueAt,
    Priority Priority,
    Guid? AssignedToId,
    Guid? LeadId,
    Guid? ClientId,
    Guid? QuoteId = null);

public record CompleteFollowUpRequest([MaxLength(4000)] string? Outcome, NewFollowUpRequest? Next);

// ---------- Dashboard ----------

public record DashboardDto(int NewLeads, int OpenLeads, int OverdueFollowUps, int TodayFollowUps, int ActiveClients,
    int Prospects, int VisitsThisMonth, IReadOnlyList<FollowUpDto> Agenda, IReadOnlyList<LeadListItemDto> RecentLeads,
    int QuotesPending, int JobsInProgress, int AppointmentsToday);
