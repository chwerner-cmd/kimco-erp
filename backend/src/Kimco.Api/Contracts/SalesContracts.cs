using System.ComponentModel.DataAnnotations;
using Kimco.Domain.Sales;

namespace Kimco.Api.Contracts;

// ---------- Products ----------

public record ProductDto(Guid Id, string Code, string Name, string? Description, ProductUnit Unit, decimal UnitPrice,
    bool CountsWheels, int WheelsPerUnit, bool IsActive);

public record SaveProductRequest(
    [Required, MaxLength(40)] string Code,
    [Required, MaxLength(160)] string Name,
    [MaxLength(1000)] string? Description,
    ProductUnit Unit,
    [Range(0, 999_999_999)] decimal UnitPrice,
    bool CountsWheels,
    [Range(1, 50)] int WheelsPerUnit,
    bool IsActive);

// ---------- Vehicles ----------

public record VehicleDto(Guid Id, Guid ClientId, string Plate, VehicleType Type, string? Brand, string? Model, int? Year,
    int WheelCount, string? Notes, int WheelsDone);

public record SaveVehicleRequest(
    [Required, MaxLength(12)] string Plate,
    VehicleType Type,
    [MaxLength(60)] string? Brand,
    [MaxLength(80)] string? Model,
    [Range(1950, 2100)] int? Year,
    [Range(1, 50)] int WheelCount,
    [MaxLength(1000)] string? Notes);

// ---------- Quotes ----------

public record ClientRefDto(Guid Id, string Name, string? TradeName, string? TaxId, string? Address, string? City,
    string? Email, string? Phone);

public record QuoteListItemDto(Guid Id, int Number, string Code, Guid ClientId, string ClientName, string? Title,
    QuoteStatus Status, DateTime IssueDate, DateTime? ValidUntil, decimal Total, int ExpectedWheels, int WheelsDone,
    UserRefDto? Owner, string? InvoiceNumber, DateTime? NextAppointmentAt, JobStage? Stage = null, int BatchCount = 0);

public record QuoteLineDto(Guid Id, Guid? ProductId, string Description, decimal Quantity, ProductUnit Unit,
    decimal UnitPrice, decimal DiscountPercent, decimal LineTotal, int Wheels,
    decimal? FinalQuantity = null, decimal? FinalLineTotal = null);

/// <summary>An invoice of the job with what has been paid so far.</summary>
public record InvoiceDto(Guid Id, string Number, DateTime Date, DateTime? DueDate, decimal Amount, decimal Paid, decimal Balance,
    string? FileUrl, string? FileName, string? Notes, IReadOnlyList<PaymentDto> Payments, Guid? BatchId = null, int? BatchNumber = null);

/// <summary>A partial delivery (avance) as the ERP shows it: quantities, amounts and how it was billed.</summary>
public record WorkBatchDto(Guid Id, int Number, DateTime DoneAt, UserRefDto? DoneBy, string? Notes, decimal Subtotal, decimal Tax,
    decimal Total, int Wheels, int WheelRecords, IReadOnlyList<WorkBatchLineDto> Lines, IReadOnlyList<QuoteMaterialDto> Materials,
    Guid? InvoiceId, string? InvoiceNumber);

public record WorkBatchLineDto(Guid QuoteLineId, string Description, decimal Quantity, decimal LineTotal);

/// <summary>A partial delivery as the field app sees it: quantities only, no prices.</summary>
public record FieldBatchDto(Guid Id, int Number, DateTime DoneAt, int Wheels, string? Notes,
    IReadOnlyList<FieldBatchLineDto> Lines, IReadOnlyList<QuoteMaterialDto> Materials, bool Invoiced);

public record FieldBatchLineDto(Guid QuoteLineId, decimal Quantity);

public record PaymentDto(Guid Id, Guid InvoiceId, DateTime Date, decimal Amount, PaymentMethod Method, string? Reference, string? Notes,
    UserRefDto? RegisteredBy);

public record ExpenseDto(Guid Id, string Concept, decimal Quantity, decimal UnitCost, decimal Total);

public record SaveExpenseRequest([MaxLength(200)] string? Concept, [Range(0, 1_000_000)] decimal Quantity,
    [Range(0, 999_999_999)] decimal UnitCost);

public record SaveExpensesRequest([Required] IReadOnlyList<SaveExpenseRequest> Expenses);

public record CreatePaymentRequest(
    DateTime Date,
    [Range(1, 9_999_999_999)] decimal Amount,
    PaymentMethod Method,
    [MaxLength(100)] string? Reference,
    [MaxLength(1000)] string? Notes);

/// <summary>An invoice as the payments module lists it.</summary>
public record InvoiceListItemDto(Guid Id, string Number, DateTime Date, DateTime? DueDate, decimal Amount, decimal Paid, decimal Balance,
    string Status, Guid QuoteId, string QuoteCode, Guid ClientId, string ClientName, DateTime? LastPaymentAt, string? FileUrl,
    int? BatchNumber = null);

public record PaymentsOverviewDto(decimal Receivable, decimal Overdue, int OverdueCount, decimal CollectedThisMonth,
    IReadOnlyList<InvoiceListItemDto> Invoices);

/// <summary>What was agreed when the client accepted: how the tires arrive and the client's purchase document.</summary>
public record AcceptanceDto(FulfillmentMode Fulfillment, string? DocType, string? DocNumber, string? FileUrl, string? FileName);

public record QuoteMaterialDto(Guid Id, string Description, decimal Quantity, string? Unit);

/// <summary>The workshop close: final quantities live on the lines; this carries the rest.</summary>
public record WorkCloseDto(DateTime DoneAt, UserRefDto? DoneBy, string? Notes, decimal FinalSubtotal, decimal FinalTax,
    decimal FinalTotal, IReadOnlyList<QuoteMaterialDto> Materials);

public record QuoteDetailDto(Guid Id, int Number, string Code, ClientRefDto Client, ContactDto? Contact, UserRefDto? Owner,
    QuoteStatus Status, DateTime IssueDate, DateTime? ValidUntil, string? Title, string? Notes, string? Terms,
    decimal Subtotal, decimal TaxRate, decimal Tax, decimal Total, int ExpectedWheels, int WheelsDone, int TiresWithKimco,
    DateTime? SentAt, DateTime? ApprovedAt, DateTime? CompletedAt, IReadOnlyList<InvoiceDto> Invoices,
    IReadOnlyList<QuoteLineDto> Lines, IReadOnlyList<ActivityDto> Activities, IReadOnlyList<FollowUpDto> FollowUps,
    IReadOnlyList<AppointmentDto> Appointments,
    JobStage? Stage, string? StatusReason, AcceptanceDto? Acceptance, int TiresReceived, int TiresDelivered, WorkCloseDto? WorkClose,
    IReadOnlyList<ExpenseDto> Expenses, IReadOnlyList<WorkBatchDto> Batches);

public record CloseWorkLineRequest(Guid LineId, [Range(0, 1_000_000)] decimal FinalQuantity);

public record CloseWorkMaterialRequest([MaxLength(200)] string? Description, [Range(0, 1_000_000)] decimal Quantity,
    [MaxLength(20)] string? Unit);

public record CloseWorkRequest(
    [Required] IReadOnlyList<CloseWorkLineRequest> Lines,
    [Required] IReadOnlyList<CloseWorkMaterialRequest> Materials,
    [MaxLength(4000)] string? Notes);

public record SaveQuoteLineRequest(
    Guid? ProductId,
    [Required, MaxLength(500)] string Description,
    [Range(0.01, 1_000_000)] decimal Quantity,
    [Range(0, 999_999_999)] decimal UnitPrice,
    [Range(0, 100)] decimal DiscountPercent);

public record SaveQuoteRequest(
    [Required] Guid ClientId,
    Guid? ContactId,
    Guid? OwnerId,
    [MaxLength(200)] string? Title,
    DateTime? IssueDate,
    DateTime? ValidUntil,
    [MaxLength(4000)] string? Notes,
    [MaxLength(4000)] string? Terms,
    [Required] IReadOnlyList<SaveQuoteLineRequest> Lines);

public record ChangeQuoteStatusRequest(QuoteStatus Status, [MaxLength(1000)] string? Comment);

// ---------- Work: wheels, movements, photos ----------

public record PhotoDto(Guid Id, string Url, string FileName, DateTime CreatedAt);

public record WheelRecordDto(Guid Id, Guid QuoteId, Guid? VehicleId, string? Plate, string? Position, string? TireBrand,
    string? TireSize, string? Serial, Guid? ProductId, string? ProductName, decimal? ProductQuantity, string? Notes,
    DateTime WorkedAt, UserRefDto WorkedBy, IReadOnlyList<PhotoDto> Photos, Guid? BatchId = null);

public record SaveWheelRequest(
    Guid? VehicleId,
    [MaxLength(12)] string? Plate,
    [MaxLength(60)] string? Position,
    [MaxLength(60)] string? TireBrand,
    [MaxLength(40)] string? TireSize,
    [MaxLength(60)] string? Serial,
    Guid? ProductId,
    [Range(0, 1_000_000)] decimal? ProductQuantity,
    [MaxLength(2000)] string? Notes,
    DateTime? WorkedAt);

public record MovementDto(Guid Id, Guid QuoteId, MovementType Type, DateTime OccurredAt, int TireCount, string? Location,
    string? CounterpartName, string? CounterpartId, string? Notes, UserRefDto RegisteredBy, Guid? AppointmentId,
    IReadOnlyList<PhotoDto> Photos);

public record CreateMovementRequest(
    MovementType Type,
    DateTime? OccurredAt,
    [Range(0, 10_000)] int TireCount,
    [MaxLength(200)] string? Location,
    [MaxLength(120)] string? CounterpartName,
    [MaxLength(20)] string? CounterpartId,
    [MaxLength(2000)] string? Notes,
    Guid? AppointmentId);

/// <summary>Everything the field app and the "Trabajo" tab need for one job.</summary>
public record JobWorkDto(Guid QuoteId, string Code, QuoteStatus Status, ClientRefDto Client, string? Title,
    int ExpectedWheels, int WheelsDone, int TiresWithKimco, JobStage? Stage, FulfillmentMode? Fulfillment,
    IReadOnlyList<WheelRecordDto> Wheels, IReadOnlyList<MovementDto> Movements,
    IReadOnlyList<VehicleDto> Vehicles, IReadOnlyList<ProductDto> Products, IReadOnlyList<AppointmentDto> Appointments,
    IReadOnlyList<WorkLineDto> Lines, FieldWorkCloseDto? WorkClose, IReadOnlyList<string> MaterialNames,
    IReadOnlyList<FieldBatchDto> Batches);

/// <summary>A quote line as the workshop sees it to close the job: quantities only, no prices.</summary>
public record WorkLineDto(Guid Id, string Description, decimal Quantity, ProductUnit Unit, int Wheels, decimal? FinalQuantity);

public record FieldWorkCloseDto(DateTime DoneAt, UserRefDto? DoneBy, string? Notes, IReadOnlyList<QuoteMaterialDto> Materials);

// ---------- Schedule ----------

public record AppointmentDto(Guid Id, AppointmentType Type, AppointmentStatus Status, Guid ClientId, string ClientName,
    Guid? QuoteId, string? QuoteCode, DateTime ScheduledAt, int DurationMinutes, string? Address, string? ContactName,
    string? ContactPhone, int? ExpectedTires, string? Notes, UserRefDto? AssignedTo, DateTime? DoneAt);

public record SaveAppointmentRequest(
    AppointmentType Type,
    [Required] Guid ClientId,
    Guid? QuoteId,
    DateTime ScheduledAt,
    [Range(15, 24 * 60)] int DurationMinutes,
    [MaxLength(250)] string? Address,
    [MaxLength(120)] string? ContactName,
    [MaxLength(40)] string? ContactPhone,
    [Range(0, 10_000)] int? ExpectedTires,
    [MaxLength(2000)] string? Notes,
    Guid? AssignedToId);

public record ChangeAppointmentStatusRequest(AppointmentStatus Status);

/// <summary>A job as the field app sees it: progress plus the tire balance, so it can tell what is left to do.</summary>
public record FieldJobDto(Guid Id, int Number, string Code, string ClientName, string? Title, QuoteStatus Status,
    JobStage? Stage, FulfillmentMode? Fulfillment, bool WorkDone, bool TiresReceived,
    int ExpectedWheels, int WheelsDone, int TiresWithKimco, int Movements, DateTime? NextAppointmentAt);

public record FieldHomeDto(IReadOnlyList<AppointmentDto> Appointments, IReadOnlyList<FieldJobDto> ActiveJobs);

// ---------- Reports ----------

public record ClientReportRow(Guid ClientId, string ClientName, string? TaxId, int Quotes, int ApprovedQuotes,
    decimal ApprovedAmount, decimal InvoicedAmount, int WheelsDone, int Vehicles, DateTime? LastWorkAt);

public record ClientWorkDto(Guid ClientId, int WheelsDone, int Quotes, decimal ApprovedAmount, decimal InvoicedAmount,
    DateTime? LastWorkAt, IReadOnlyList<QuoteListItemDto> QuoteList, IReadOnlyList<VehicleDto> Vehicles,
    IReadOnlyList<WheelRecordDto> RecentWheels);
