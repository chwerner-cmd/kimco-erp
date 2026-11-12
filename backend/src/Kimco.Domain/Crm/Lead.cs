using Kimco.Domain.Common;
using Kimco.Domain.Users;

namespace Kimco.Domain.Crm;

/// <summary>An inbound contact (web form, phone, email...) that has not become a client yet.</summary>
public class Lead : Entity
{
    public string FullName { get; set; } = "";
    public string? Email { get; set; }
    public string? Phone { get; set; }
    public string? Company { get; set; }
    public string? Subject { get; set; }
    public string? Message { get; set; }
    public LeadSource Source { get; set; } = LeadSource.Web;
    public string? SourceDetail { get; set; }
    public LeadStatus Status { get; set; } = LeadStatus.New;

    public Guid? AssignedToId { get; set; }
    public User? AssignedTo { get; set; }

    /// <summary>Set once the lead is converted.</summary>
    public Guid? ClientId { get; set; }
    public Client? Client { get; set; }

    public List<Activity> Activities { get; set; } = [];
    public List<FollowUp> FollowUps { get; set; } = [];
}
