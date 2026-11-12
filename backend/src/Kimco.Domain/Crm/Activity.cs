using Kimco.Domain.Common;
using Kimco.Domain.Users;

namespace Kimco.Domain.Crm;

/// <summary>Something that happened with a lead or client: a note, visit, call... Forms the timeline.</summary>
public class Activity : Entity
{
    public ActivityType Type { get; set; } = ActivityType.Note;
    public string? Subject { get; set; }
    public string Body { get; set; } = "";
    public DateTime OccurredAt { get; set; } = DateTime.UtcNow;

    public Guid? LeadId { get; set; }
    public Lead? Lead { get; set; }
    public Guid? ClientId { get; set; }
    public Client? Client { get; set; }
    public Guid? ContactId { get; set; }
    public ClientContact? Contact { get; set; }
    /// <summary>Set for quote events; ClientId is set too so they also show on the client's timeline.</summary>
    public Guid? QuoteId { get; set; }
    public Sales.Quote? Quote { get; set; }

    /// <summary>Null when the activity came from an external channel (e.g. the website form).</summary>
    public Guid? AuthorId { get; set; }
    public User? Author { get; set; }
}

/// <summary>A scheduled next step with a lead or client.</summary>
public class FollowUp : Entity
{
    public string Title { get; set; } = "";
    public string? Notes { get; set; }
    public DateTime DueAt { get; set; }
    public Priority Priority { get; set; } = Priority.Normal;
    public FollowUpStatus Status { get; set; } = FollowUpStatus.Pending;
    public DateTime? CompletedAt { get; set; }
    public string? Outcome { get; set; }

    public Guid? LeadId { get; set; }
    public Lead? Lead { get; set; }
    public Guid? ClientId { get; set; }
    public Client? Client { get; set; }
    /// <summary>Follow-up of a quote; ClientId is also set to the quote's client.</summary>
    public Guid? QuoteId { get; set; }
    public Sales.Quote? Quote { get; set; }

    public Guid AssignedToId { get; set; }
    public User AssignedTo { get; set; } = null!;
    public Guid CreatedById { get; set; }
}
