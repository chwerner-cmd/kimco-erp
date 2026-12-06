using Kimco.Domain.Common;
using Kimco.Domain.Sales;
using Kimco.Domain.Users;

namespace Kimco.Domain.Crm;

public enum BookingStatus { Pending, Confirmed, Rejected, Cancelled }

public enum BookingService { Workshop, TireDropOff, FleetEvaluation }

/// <summary>
/// A time request made from the public website (kimco.cl/agendar). It does not block the agenda by itself
/// beyond its requested slot: the team confirms it from the ERP, which creates the client (if needed)
/// and the real <see cref="Appointment"/>.
/// </summary>
public class BookingRequest : Entity
{
    /// <summary>Short human code, e.g. "W-2026-0042".</summary>
    public string Code { get; set; } = "";
    public BookingStatus Status { get; set; } = BookingStatus.Pending;
    public BookingService Service { get; set; }
    public bool IsCompany { get; set; }

    public string VehicleType { get; set; } = "";
    public int VehicleCount { get; set; } = 1;
    public int Tires { get; set; }
    public string? TireSize { get; set; }
    public string? Plate { get; set; }

    /// <summary>Exact slot chosen on the website (UTC), when online availability was offered.</summary>
    public DateTime? RequestedStart { get; set; }
    /// <summary>Otherwise, the customer's preferred day and window ("manana", "tarde", "cualquiera").</summary>
    public DateOnly? PreferredDate { get; set; }
    public string? PreferredWindow { get; set; }
    public int DurationMinutes { get; set; } = 60;

    public string FullName { get; set; } = "";
    public string? Email { get; set; }
    public string Phone { get; set; } = "";
    public string? Company { get; set; }
    public string? CompanyTaxId { get; set; }
    public string? Commune { get; set; }
    public string? Notes { get; set; }
    public string? SourceDetail { get; set; }
    public DateTime ConsentAt { get; set; } = DateTime.UtcNow;

    /// <summary>The CRM lead this request was registered under.</summary>
    public Guid? LeadId { get; set; }
    public Lead? Lead { get; set; }

    /// <summary>Set when confirmed.</summary>
    public Guid? ClientId { get; set; }
    public Client? Client { get; set; }
    public Guid? AppointmentId { get; set; }
    public Appointment? Appointment { get; set; }

    public Guid? ReviewedById { get; set; }
    public User? ReviewedBy { get; set; }
    public DateTime? ReviewedAt { get; set; }
    public string? ReviewNote { get; set; }
}
