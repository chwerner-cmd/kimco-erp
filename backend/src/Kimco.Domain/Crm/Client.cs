using Kimco.Domain.Common;
using Kimco.Domain.Users;

namespace Kimco.Domain.Crm;

public class Client : Entity
{
    /// <summary>Razón social / legal name.</summary>
    public string Name { get; set; } = "";
    public string? TradeName { get; set; }
    public string? TaxId { get; set; }
    public string? Industry { get; set; }
    public string? Email { get; set; }
    public string? Phone { get; set; }
    public string? Website { get; set; }
    public string? Address { get; set; }
    public string? City { get; set; }
    public string? Region { get; set; }
    public string? Notes { get; set; }
    public LeadSource Origin { get; set; } = LeadSource.Visit;
    public ClientStatus Status { get; set; } = ClientStatus.Prospect;

    public Guid? OwnerId { get; set; }
    public User? Owner { get; set; }

    public List<ClientContact> Contacts { get; set; } = [];
    public List<Activity> Activities { get; set; } = [];
    public List<FollowUp> FollowUps { get; set; } = [];
}

public class ClientContact : Entity
{
    public Guid ClientId { get; set; }
    public Client Client { get; set; } = null!;
    public string FullName { get; set; } = "";
    public string? Position { get; set; }
    public string? Email { get; set; }
    public string? Phone { get; set; }
    public bool IsPrimary { get; set; }
}
