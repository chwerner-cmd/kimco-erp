using Kimco.Domain.Common;
using Kimco.Domain.Crm;
using Kimco.Domain.Users;

namespace Kimco.Domain.Sales;

/// <summary>One wheel/tire worked on for a job, with its photos. The unit for "how much we've done per client".</summary>
public class WheelRecord : Entity
{
    public Guid QuoteId { get; set; }
    public Quote Quote { get; set; } = null!;
    public Guid ClientId { get; set; }
    public Guid? VehicleId { get; set; }
    public Vehicle? Vehicle { get; set; }
    /// <summary>Copied from the vehicle (or typed) so the record survives vehicle edits.</summary>
    public string? Plate { get; set; }
    /// <summary>Delantera izquierda, Eje 2 derecha exterior, Repuesto…</summary>
    public string? Position { get; set; }
    public string? TireBrand { get; set; }
    /// <summary>Medida, e.g. 265/70 R16.</summary>
    public string? TireSize { get; set; }
    /// <summary>DOT or serial engraved on the tire, to identify it later.</summary>
    public string? Serial { get; set; }
    public Guid? ProductId { get; set; }
    public Product? Product { get; set; }
    /// <summary>Amount of product applied (ml, units…), free number.</summary>
    public decimal? ProductQuantity { get; set; }
    public string? Notes { get; set; }
    public DateTime WorkedAt { get; set; } = DateTime.UtcNow;
    public Guid WorkedById { get; set; }
    public User WorkedBy { get; set; } = null!;
    public List<StoredFile> Photos { get; set; } = [];
    /// <summary>The partial delivery (avance) that closed this wheel; null while it is not in any batch yet.</summary>
    public Guid? WorkBatchId { get; set; }
}

public enum MovementType
{
    /// <summary>Kimco picks the tires/vehicle up at the client.</summary>
    PickupAtClient,
    /// <summary>The client brings them to the workshop.</summary>
    ReceivedAtWorkshop,
    /// <summary>Work done at the client's site (nothing is moved).</summary>
    WorkOnSite,
    /// <summary>Kimco takes them back to the client.</summary>
    DeliveredToClient,
    /// <summary>The client collects them at the workshop.</summary>
    CollectedAtWorkshop,
}

/// <summary>A hand-over of tires between Kimco and the client: counted and photographed so there are no disputes.</summary>
public class TireMovement : Entity
{
    public Guid QuoteId { get; set; }
    public Quote Quote { get; set; } = null!;
    public Guid ClientId { get; set; }
    public Guid? AppointmentId { get; set; }
    public Appointment? Appointment { get; set; }
    public MovementType Type { get; set; }
    public DateTime OccurredAt { get; set; } = DateTime.UtcNow;
    public int TireCount { get; set; }
    public string? Location { get; set; }
    /// <summary>Person on the client side who handed over or received the tires.</summary>
    public string? CounterpartName { get; set; }
    public string? CounterpartId { get; set; }
    public string? Notes { get; set; }
    public Guid RegisteredById { get; set; }
    public User RegisteredBy { get; set; } = null!;
    public List<StoredFile> Photos { get; set; } = [];
}

public enum AppointmentType { Pickup, Delivery, OnSiteWork, WorkshopDropOff, Visit }

public enum AppointmentStatus { Scheduled, Confirmed, Done, Cancelled, NoShow }

public class Appointment : Entity
{
    public AppointmentType Type { get; set; }
    public AppointmentStatus Status { get; set; } = AppointmentStatus.Scheduled;
    public Guid ClientId { get; set; }
    public Client Client { get; set; } = null!;
    public Guid? QuoteId { get; set; }
    public Quote? Quote { get; set; }
    public DateTime ScheduledAt { get; set; }
    public int DurationMinutes { get; set; } = 60;
    public string? Address { get; set; }
    public string? ContactName { get; set; }
    public string? ContactPhone { get; set; }
    public int? ExpectedTires { get; set; }
    public string? Notes { get; set; }
    public Guid? AssignedToId { get; set; }
    public User? AssignedTo { get; set; }
    public DateTime? DoneAt { get; set; }
    public Guid CreatedById { get; set; }
}

public enum FileKind { Photo, Invoice, CustomerDocument, Other }

/// <summary>An uploaded file (photo, invoice PDF). Bytes live in the file storage; this is the index.</summary>
public class StoredFile
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public FileKind Kind { get; set; }
    public string FileName { get; set; } = "";
    public string ContentType { get; set; } = "";
    public long Size { get; set; }
    /// <summary>Path relative to the storage root, e.g. 2026/10/{id}.jpg.</summary>
    public string StoragePath { get; set; } = "";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public Guid UploadedById { get; set; }

    public Guid? WheelRecordId { get; set; }
    public Guid? MovementId { get; set; }
    public Guid? QuoteId { get; set; }
}
