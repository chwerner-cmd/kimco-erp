using Kimco.Domain.Common;

namespace Kimco.Domain.Sales;

/// <summary>
/// An invoice issued in the external billing system for a job. A job can have several (partial billing, a later
/// complementary invoice). The first one completes the job; Quote.Invoice* keep a summary for lists and reports.
/// </summary>
public class Invoice : Entity
{
    public Guid QuoteId { get; set; }
    public Quote Quote { get; set; } = null!;
    public Guid ClientId { get; set; }
    public string Number { get; set; } = "";
    public DateTime Date { get; set; }
    /// <summary>When the client should pay; drives "vencida" in the payments module.</summary>
    public DateTime? DueDate { get; set; }
    /// <summary>Total with tax, as printed on the invoice.</summary>
    public decimal Amount { get; set; }
    public Guid? FileId { get; set; }
    public string? Notes { get; set; }
    public Guid CreatedById { get; set; }
    /// <summary>The partial delivery this invoice bills, if any (one invoice per batch).</summary>
    public Guid? WorkBatchId { get; set; }
    public WorkBatch? WorkBatch { get; set; }
    public List<Payment> Payments { get; set; } = [];
}

public enum PaymentMethod { Transfer, Check, Cash, Card, Other }

/// <summary>Money received against an invoice. Partial payments are allowed; the balance is derived.</summary>
public class Payment : Entity
{
    public Guid InvoiceId { get; set; }
    public Invoice Invoice { get; set; } = null!;
    public DateTime Date { get; set; }
    public decimal Amount { get; set; }
    public PaymentMethod Method { get; set; } = PaymentMethod.Transfer;
    /// <summary>Transfer id, check number…</summary>
    public string? Reference { get; set; }
    public string? Notes { get; set; }
    public Guid RegisteredById { get; set; }
}

/// <summary>A cost of the job (supplies, freight, subcontracted work…) to value it against what was sold.</summary>
public class QuoteExpense
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid QuoteId { get; set; }
    public int SortOrder { get; set; }
    public string Concept { get; set; } = "";
    public decimal Quantity { get; set; } = 1;
    /// <summary>Net unit cost.</summary>
    public decimal UnitCost { get; set; }
    public decimal Total { get; set; }
}

/// <summary>
/// A partial delivery of a job ("avance"): the client's OC covers everything, but the tires arrive and are finished in
/// batches. Each batch fixes what was done (quantities per quote line, same prices), can be delivered and invoiced on
/// its own, and owns the wheels registered until it was closed (for the per-batch client report). The final workshop
/// close (Quote.WorkDoneAt) still ends the job, possibly with a balance never executed.
/// </summary>
public class WorkBatch : Entity
{
    public Guid QuoteId { get; set; }
    public Quote Quote { get; set; } = null!;
    /// <summary>1, 2, 3… within the job.</summary>
    public int Number { get; set; }
    public DateTime DoneAt { get; set; }
    public Guid DoneById { get; set; }
    public string? Notes { get; set; }
    /// <summary>Net, VAT and total of this batch at the quote's prices.</summary>
    public decimal Subtotal { get; set; }
    public decimal Tax { get; set; }
    public decimal Total { get; set; }
    /// <summary>Tires this batch represents (lines of wheel products), what may be handed back.</summary>
    public int Wheels { get; set; }
    public List<WorkBatchLine> Lines { get; set; } = [];
    public List<WorkBatchMaterial> Materials { get; set; } = [];
}

public class WorkBatchLine
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid WorkBatchId { get; set; }
    public Guid QuoteLineId { get; set; }
    public decimal Quantity { get; set; }
    public decimal LineTotal { get; set; }
}

public class WorkBatchMaterial
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid WorkBatchId { get; set; }
    public int SortOrder { get; set; }
    public string Description { get; set; } = "";
    public decimal Quantity { get; set; }
    public string? Unit { get; set; }
}
