using Kimco.Domain.Common;
using Kimco.Domain.Crm;
using Kimco.Domain.Users;

namespace Kimco.Domain.Sales;

public enum ProductUnit { Unit, Wheel, Vehicle, Liter, Kit, Service }

public enum QuoteStatus { Draft, Sent, Approved, Rejected, InProgress, Completed, Cancelled }

/// <summary>How the tires get to the workshop, chosen when the quote is accepted. It decides the job's path.</summary>
public enum FulfillmentMode
{
    /// <summary>Kimco picks the tires up at the client and takes them back (pickup and delivery are scheduled).</summary>
    Pickup,
    /// <summary>The client brings the tires to the workshop and collects them there.</summary>
    DropOff,
}

/// <summary>
/// Where an accepted job stands. Derived from the quote, its movements and the workshop close (never stored),
/// so it can't drift out of sync: see JobStages.Of.
/// </summary>
public enum JobStage
{
    /// <summary>Pickup mode, tires still at the client.</summary>
    ToPickUp,
    /// <summary>Drop-off mode, waiting for the client to bring the tires.</summary>
    AwaitingDropOff,
    /// <summary>Tires at the workshop; sealing/application in progress until the workshop closes the work.</summary>
    InWorkshop,
    /// <summary>Work closed, tires still with Kimco.</summary>
    ReadyToDeliver,
    /// <summary>Delivered; only the invoice is missing.</summary>
    ToInvoice,
    /// <summary>Invoice attached.</summary>
    Closed,
}

public static class JobStages
{
    public static JobStage? Of(QuoteStatus status, FulfillmentMode? mode, bool tiresReceived, bool workDone, int tiresWithKimco) =>
        status switch
        {
            QuoteStatus.Completed => JobStage.Closed,
            QuoteStatus.Approved or QuoteStatus.InProgress when !tiresReceived && !workDone =>
                mode == FulfillmentMode.DropOff ? JobStage.AwaitingDropOff : JobStage.ToPickUp,
            QuoteStatus.Approved or QuoteStatus.InProgress when !workDone => JobStage.InWorkshop,
            QuoteStatus.Approved or QuoteStatus.InProgress when tiresWithKimco > 0 => JobStage.ReadyToDeliver,
            QuoteStatus.Approved or QuoteStatus.InProgress => JobStage.ToInvoice,
            _ => null,
        };
}

/// <summary>Something Kimco sells: a product (e.g. a tire treatment) or a service, priced net of VAT.</summary>
public class Product : Entity
{
    public string Code { get; set; } = "";
    public string Name { get; set; } = "";
    public string? Description { get; set; }
    public ProductUnit Unit { get; set; } = ProductUnit.Unit;
    public decimal UnitPrice { get; set; }

    /// <summary>
    /// Each unit sold is one wheel worked on (or, with Unit = Vehicle, WheelsPerUnit wheels).
    /// Drives the "expected wheels" count of a quote, which the field app checks against.
    /// </summary>
    public bool CountsWheels { get; set; }
    public int WheelsPerUnit { get; set; } = 1;
    public bool IsActive { get; set; } = true;
}

/// <summary>A quote is also the job: once approved, wheels and movements are registered on it until it's invoiced.</summary>
public class Quote : Entity
{
    /// <summary>Correlative from a SQL Server sequence; shown as COT-000123.</summary>
    public int Number { get; set; }
    public Guid ClientId { get; set; }
    public Client Client { get; set; } = null!;
    public Guid? ContactId { get; set; }
    public ClientContact? Contact { get; set; }
    public Guid? OwnerId { get; set; }
    public User? Owner { get; set; }

    public QuoteStatus Status { get; set; } = QuoteStatus.Draft;
    public DateTime IssueDate { get; set; } = DateTime.UtcNow;
    public DateTime? ValidUntil { get; set; }
    public string? Title { get; set; }
    public string? Notes { get; set; }
    /// <summary>Terms printed on the quote (payment, delivery, warranty…).</summary>
    public string? Terms { get; set; }

    public decimal Subtotal { get; set; }
    public decimal TaxRate { get; set; }
    public decimal Tax { get; set; }
    public decimal Total { get; set; }
    /// <summary>Sum of wheels implied by the lines (products with CountsWheels).</summary>
    public int ExpectedWheels { get; set; }

    public DateTime? SentAt { get; set; }
    public DateTime? ApprovedAt { get; set; }
    public DateTime? CompletedAt { get; set; }

    /// <summary>Why it was rejected or cancelled (required for those statuses).</summary>
    public string? StatusReason { get; set; }

    // Acceptance: how the tires arrive and the document the client requires to start (OC, SOLPED…).
    public FulfillmentMode? Fulfillment { get; set; }
    /// <summary>"Orden de compra", "SOLPED", "HES", "Contrato", "Otro"; null when the client requires none.</summary>
    public string? CustomerDocType { get; set; }
    public string? CustomerDocNumber { get; set; }
    public Guid? CustomerDocFileId { get; set; }

    // Workshop close: the work is done; final quantities on the lines and materials used reconcile the final amount.
    public DateTime? WorkDoneAt { get; set; }
    public Guid? WorkDoneById { get; set; }
    public string? WorkNotes { get; set; }
    /// <summary>Totals with the final quantities (what should be invoiced). Null until the workshop closes the work.</summary>
    public decimal? FinalSubtotal { get; set; }
    public decimal? FinalTax { get; set; }
    public decimal? FinalTotal { get; set; }
    public List<QuoteMaterial> Materials { get; set; } = [];
    /// <summary>Job costs entered by the office (supplies, freight…), to value the job.</summary>
    public List<QuoteExpense> Expenses { get; set; } = [];

    // Summary of the job's invoices (see Invoice), kept in sync so lists, search and reports stay simple:
    // numbers joined, latest date, total amount. The first invoice completes the job.
    public string? InvoiceNumber { get; set; }
    public DateTime? InvoiceDate { get; set; }
    public decimal? InvoiceAmount { get; set; }
    public Guid? InvoiceFileId { get; set; }
    public List<Invoice> Invoices { get; set; } = [];
    /// <summary>Partial deliveries when the work is finished and billed in batches (see WorkBatch).</summary>
    public List<WorkBatch> Batches { get; set; } = [];

    public List<QuoteLine> Lines { get; set; } = [];
    public List<WheelRecord> Wheels { get; set; } = [];
    public List<TireMovement> Movements { get; set; } = [];
    public List<Appointment> Appointments { get; set; } = [];

    public string Code => $"COT-{Number:D6}";
}

public class QuoteLine
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid QuoteId { get; set; }
    public int SortOrder { get; set; }
    public Guid? ProductId { get; set; }
    public Product? Product { get; set; }
    public string Description { get; set; } = "";
    public decimal Quantity { get; set; } = 1;
    public ProductUnit Unit { get; set; } = ProductUnit.Unit;
    public decimal UnitPrice { get; set; }
    public decimal DiscountPercent { get; set; }
    public decimal LineTotal { get; set; }
    /// <summary>Wheels this line represents (copied from the product when the line is saved).</summary>
    public int Wheels { get; set; }
    /// <summary>Quantity actually done, set when the workshop closes the work (more or fewer tires may come in).</summary>
    public decimal? FinalQuantity { get; set; }
    public decimal? FinalLineTotal { get; set; }
}

/// <summary>Material used on a job (sealant liters, valves, patches…), recorded when the workshop closes the work.</summary>
public class QuoteMaterial
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid QuoteId { get; set; }
    public int SortOrder { get; set; }
    public string Description { get; set; } = "";
    public decimal Quantity { get; set; }
    /// <summary>Free text: "L", "ml", "un", "kg"…</summary>
    public string? Unit { get; set; }
}

public enum VehicleType { Car, Pickup, Truck, Bus, Machinery, Motorcycle, Trailer, Other }

public class Vehicle : Entity
{
    public Guid ClientId { get; set; }
    public Client Client { get; set; } = null!;
    /// <summary>Patente, stored normalized (uppercase, no spaces or dashes).</summary>
    public string Plate { get; set; } = "";
    public VehicleType Type { get; set; } = VehicleType.Car;
    public string? Brand { get; set; }
    public string? Model { get; set; }
    public int? Year { get; set; }
    public int WheelCount { get; set; } = 4;
    public string? Notes { get; set; }
}
