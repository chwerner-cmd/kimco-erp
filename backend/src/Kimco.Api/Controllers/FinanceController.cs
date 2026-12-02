using Kimco.Api.Auth;
using Kimco.Api.Contracts;
using Kimco.Api.Infrastructure;
using Kimco.Domain.Sales;
using Kimco.Domain.Users;
using Kimco.Infrastructure.Data;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Kimco.Api.Controllers;

/// <summary>Invoices of a job (one or several) and the payments received against them.</summary>
[ApiController]
[Route("api")]
public class FinanceController(KimcoDbContext db, FileStorage storage, FileUrlSigner signer) : ControllerBase
{
    private static readonly Dictionary<PaymentMethod, string> MethodLabels = new()
    {
        [PaymentMethod.Transfer] = "Transferencia", [PaymentMethod.Check] = "Cheque", [PaymentMethod.Cash] = "Efectivo",
        [PaymentMethod.Card] = "Tarjeta", [PaymentMethod.Other] = "Otro",
    };

    // ---------- Invoices ----------

    /// <summary>
    /// Adds an invoice issued in the billing system. The first one closes the job (it must be delivered and closed);
    /// a completed job can take more (complementary or partial invoices).
    /// </summary>
    [HttpPost("quotes/{id:guid}/invoices")]
    [HasPermission(Permissions.QuotesApprove)]
    [RequestSizeLimit(FileStorage.MaxBytes + 1024 * 1024)]
    public async Task<IActionResult> AddInvoice(Guid id, [FromForm] string number, [FromForm] DateTime date, [FromForm] decimal amount,
        [FromForm] DateTime? dueDate, [FromForm] string? notes, IFormFile? file, [FromForm] Guid? batchId)
    {
        var quote = await db.Quotes.VisibleTo(User).FirstOrDefaultAsync(x => x.Id == id);
        if (quote is null) return NotFound();
        WorkBatch? batch = null;
        if (batchId is { } bid)
        {
            // Billing a partial delivery: allowed while the job is in progress; it doesn't close the job.
            if (quote.Status is not (QuoteStatus.Approved or QuoteStatus.InProgress or QuoteStatus.Completed))
                return Problem(statusCode: 409, title: "Solo se puede facturar una cotización aprobada, en curso o completada.");
            batch = await db.WorkBatches.FirstOrDefaultAsync(b => b.Id == bid && b.QuoteId == id);
            if (batch is null) return Invalid("batchId", "El avance no pertenece a este trabajo.");
            if (await db.Invoices.AnyAsync(i => i.WorkBatchId == bid))
                return Invalid("batchId", $"El avance N° {batch.Number} ya tiene factura.");
        }
        else if (quote.Status != QuoteStatus.Completed)
        {
            if (quote.Status is not (QuoteStatus.Approved or QuoteStatus.InProgress))
                return Problem(statusCode: 409, title: "Solo se puede facturar una cotización aprobada, en curso o completada.");
            // The first invoice is the last step: the work must be closed (final amounts) and every tire returned.
            var (_, _, stage) = await db.JobStateAsync(quote);
            if (stage is JobStage.ToPickUp or JobStage.AwaitingDropOff or JobStage.InWorkshop)
                return Problem(statusCode: 409, title: "Antes de facturar, el taller debe cerrar el trabajo con las cantidades finales.");
            if (stage == JobStage.ReadyToDeliver)
                return Problem(statusCode: 409, title: "Antes de facturar, registra la entrega de los neumáticos al cliente.");
        }
        if (file is null) return Invalid("file", "Adjunta el PDF de la factura electrónica.");
        if (Validate(number, amount, date, dueDate, notes) is { } error) return error;
        if (FileStorage.Validate(file, FileKind.Invoice) is { } fileError) return Invalid("file", fileError);
        if (await db.Invoices.AnyAsync(i => i.QuoteId == id && i.Number == number.Trim()))
            return Invalid("number", $"La factura N° {number.Trim()} ya está registrada en este trabajo.");

        var invoice = new Invoice
        {
            QuoteId = quote.Id, ClientId = quote.ClientId, CreatedById = User.GetUserId(),
        };
        Apply(invoice, number, date, amount, dueDate, notes);
        invoice.FileId = await SaveFile(file, quote.Id);
        invoice.WorkBatchId = batch?.Id;
        db.Invoices.Add(invoice);

        if (batch is not null)
        {
            db.LogQuoteActivity(quote, User.GetUserId(), $"Factura N° {invoice.Number} del avance N° {batch.Number}",
                $"Monto facturado: {Money(invoice.Amount)} (avance {Money(batch.Total)})");
            await db.SaveChangesAsync();
            await SyncSummary(quote.Id);
            await BatchesController.TryCompleteAsync(db, quote, User.GetUserId());
            return NoContent();
        }

        var first = quote.Status != QuoteStatus.Completed;
        quote.Status = QuoteStatus.Completed;
        quote.CompletedAt ??= DateTime.UtcNow;
        db.LogQuoteActivity(quote, User.GetUserId(),
            first ? $"Trabajo completado con factura N° {invoice.Number}" : $"Factura N° {invoice.Number} agregada",
            $"Monto facturado: {Money(invoice.Amount)}");
        await db.SaveChangesAsync();
        await SyncSummary(quote.Id);
        return NoContent();
    }

    /// <summary>Corrects an invoice's data; the PDF is replaced only if a new one is sent.</summary>
    [HttpPut("invoices/{id:guid}")]
    [HasPermission(Permissions.QuotesApprove)]
    [RequestSizeLimit(FileStorage.MaxBytes + 1024 * 1024)]
    public async Task<IActionResult> UpdateInvoice(Guid id, [FromForm] string number, [FromForm] DateTime date, [FromForm] decimal amount,
        [FromForm] DateTime? dueDate, [FromForm] string? notes, IFormFile? file, [FromForm] Guid? batchId)
    {
        var invoice = await db.Invoices.Include(i => i.Quote).Include(i => i.Payments).FirstOrDefaultAsync(i => i.Id == id);
        if (invoice is null || !await db.Quotes.VisibleTo(User).AnyAsync(q => q.Id == invoice.QuoteId)) return NotFound();
        if (Validate(number, amount, date, dueDate, notes) is { } error) return error;
        if (file is not null && FileStorage.Validate(file, FileKind.Invoice) is { } fileError) return Invalid("file", fileError);
        if (await db.Invoices.AnyAsync(i => i.QuoteId == invoice.QuoteId && i.Id != id && i.Number == number.Trim()))
            return Invalid("number", $"La factura N° {number.Trim()} ya está registrada en este trabajo.");
        var paid = invoice.Payments.Sum(p => p.Amount);
        if (Math.Round(amount, 0) < paid)
            return Invalid("amount", $"Ya se registraron pagos por {Money(paid)}; el monto no puede ser menor.");

        if (batchId is { } bid && bid != invoice.WorkBatchId)
        {
            var batch = await db.WorkBatches.FirstOrDefaultAsync(b => b.Id == bid && b.QuoteId == invoice.QuoteId);
            if (batch is null) return Invalid("batchId", "El avance no pertenece a este trabajo.");
            if (await db.Invoices.AnyAsync(i => i.WorkBatchId == bid && i.Id != id))
                return Invalid("batchId", $"El avance N° {batch.Number} ya tiene factura.");
        }
        invoice.WorkBatchId = batchId;
        Apply(invoice, number, date, amount, dueDate, notes);
        if (file is not null) invoice.FileId = await SaveFile(file, invoice.QuoteId);
        invoice.UpdatedAt = DateTime.UtcNow;
        db.LogQuoteActivity(invoice.Quote, User.GetUserId(), $"Factura N° {invoice.Number} corregida", $"Monto: {Money(invoice.Amount)}");
        await db.SaveChangesAsync();
        await SyncSummary(invoice.QuoteId);
        return NoContent();
    }

    /// <summary>Removes an invoice (e.g. voided). Without invoices left the job is reopened. Not allowed once paid.</summary>
    [HttpDelete("invoices/{id:guid}")]
    [HasPermission(Permissions.QuotesApprove)]
    public async Task<IActionResult> DeleteInvoice(Guid id)
    {
        var invoice = await db.Invoices.Include(i => i.Quote).FirstOrDefaultAsync(i => i.Id == id);
        if (invoice is null || !await db.Quotes.VisibleTo(User).AnyAsync(q => q.Id == invoice.QuoteId)) return NotFound();
        if (await db.Payments.AnyAsync(p => p.InvoiceId == id))
            return Problem(statusCode: 409, title: "Esta factura tiene pagos registrados. Elimina primero los pagos.");

        var quote = invoice.Quote;
        db.Invoices.Remove(invoice); // the PDF stays in Files for audit
        var last = !await db.Invoices.AnyAsync(i => i.QuoteId == quote.Id && i.Id != id);
        // Billed in batches, the job is complete only while the invoices cover the final amount.
        var shortNow = !last && quote.Status == QuoteStatus.Completed && await db.WorkBatches.AnyAsync(b => b.QuoteId == quote.Id)
            && (await db.Invoices.Where(i => i.QuoteId == quote.Id && i.Id != id).SumAsync(i => i.Amount)) < (quote.FinalTotal ?? quote.Total);
        if (last || shortNow)
        {
            quote.CompletedAt = null;
            quote.Status = await db.WheelRecords.AnyAsync(w => w.QuoteId == quote.Id) || await db.TireMovements.AnyAsync(m => m.QuoteId == quote.Id)
                ? QuoteStatus.InProgress
                : QuoteStatus.Approved;
        }
        db.LogQuoteActivity(quote, User.GetUserId(), last || shortNow ? $"Factura N° {invoice.Number} quitada; trabajo reabierto" : $"Factura N° {invoice.Number} quitada");
        await db.SaveChangesAsync();
        await SyncSummary(quote.Id);
        return NoContent();
    }

    // ---------- Payments ----------

    /// <summary>Invoices with their balance, for the payments module. status: pending (default) · paid · all.</summary>
    [HttpGet("payments/overview")]
    [HasPermission(Permissions.PaymentsView)]
    public async Task<PaymentsOverviewDto> Overview(string? status, string? q)
    {
        var rows = await db.Invoices.AsNoTracking()
            .Select(i => new
            {
                i.Id, i.Number, i.Date, i.DueDate, i.Amount, i.QuoteId, QuoteNumber = i.Quote.Number, i.ClientId,
                ClientName = i.Quote.Client.TradeName ?? i.Quote.Client.Name, i.FileId,
                Paid = i.Payments.Sum(p => (decimal?)p.Amount) ?? 0,
                LastPaymentAt = i.Payments.Max(p => (DateTime?)p.Date),
                BatchNumber = i.WorkBatch == null ? (int?)null : i.WorkBatch.Number,
            })
            .ToListAsync();

        var today = DateTime.UtcNow.Date;
        var items = rows.Select(r =>
        {
            var balance = r.Amount - r.Paid;
            var st = balance <= 0 ? "Paid" : r.DueDate is { } d && d.Date < today ? "Overdue" : r.Paid > 0 ? "Partial" : "Pending";
            return new InvoiceListItemDto(r.Id, r.Number, r.Date, r.DueDate, r.Amount, r.Paid, balance, st, r.QuoteId,
                SalesQueries.QuoteCode(r.QuoteNumber), r.ClientId, r.ClientName, r.LastPaymentAt, r.FileId is { } f ? signer.Url(f) : null,
                r.BatchNumber);
        }).ToList();

        var monthStart = new DateTime(today.Year, today.Month, 1, 0, 0, 0, DateTimeKind.Utc);
        var collected = await db.Payments.Where(p => p.Date >= monthStart).SumAsync(p => (decimal?)p.Amount) ?? 0;
        var open = items.Where(i => i.Balance > 0).ToList();

        IEnumerable<InvoiceListItemDto> list = (status ?? "pending") switch
        {
            "paid" => items.Where(i => i.Status == "Paid"),
            "all" => items,
            _ => open,
        };
        if (!string.IsNullOrWhiteSpace(q))
        {
            var t = q.Trim().ToLower();
            list = list.Where(i => i.Number.ToLower().Contains(t) || i.ClientName.ToLower().Contains(t) || i.QuoteCode.ToLower().Contains(t));
        }
        // Pending first by due date (oldest first); paid ones by most recent.
        list = (status ?? "pending") == "pending"
            ? list.OrderBy(i => i.DueDate ?? i.Date)
            : list.OrderByDescending(i => i.Date);

        return new PaymentsOverviewDto(open.Sum(i => i.Balance), open.Where(i => i.Status == "Overdue").Sum(i => i.Balance),
            open.Count(i => i.Status == "Overdue"), collected, list.ToList());
    }

    [HttpPost("invoices/{id:guid}/payments")]
    [HasPermission(Permissions.PaymentsManage)]
    public async Task<IActionResult> AddPayment(Guid id, CreatePaymentRequest req)
    {
        var invoice = await db.Invoices.Include(i => i.Quote).Include(i => i.Payments).FirstOrDefaultAsync(i => i.Id == id);
        if (invoice is null) return NotFound();
        var amount = Math.Round(req.Amount, 0);
        var balance = invoice.Amount - invoice.Payments.Sum(p => p.Amount);
        if (balance <= 0) return Problem(statusCode: 409, title: $"La factura N° {invoice.Number} ya está pagada.");
        if (amount > balance) return Invalid("amount", $"El saldo de la factura es {Money(balance)}; el pago no puede ser mayor.");

        db.Payments.Add(new Payment
        {
            InvoiceId = id, Date = AtNoon(req.Date), Amount = amount, Method = req.Method,
            Reference = req.Reference.Clean(), Notes = req.Notes.Clean(), RegisteredById = User.GetUserId(),
        });
        db.LogQuoteActivity(invoice.Quote, User.GetUserId(), $"Pago de factura N° {invoice.Number}: {Money(amount)}",
            string.Join(" · ", new[] { MethodLabels[req.Method], req.Reference.Clean(), amount == balance ? "Factura pagada" : $"Saldo {Money(balance - amount)}" }
                .Where(s => s is not null)));
        await db.SaveChangesAsync();
        return NoContent();
    }

    [HttpDelete("payments/{id:guid}")]
    [HasPermission(Permissions.PaymentsManage)]
    public async Task<IActionResult> DeletePayment(Guid id)
    {
        var payment = await db.Payments.Include(p => p.Invoice).ThenInclude(i => i.Quote).FirstOrDefaultAsync(p => p.Id == id);
        if (payment is null) return NotFound();
        db.Payments.Remove(payment);
        db.LogQuoteActivity(payment.Invoice.Quote, User.GetUserId(),
            $"Pago de factura N° {payment.Invoice.Number} eliminado: {Money(payment.Amount)}");
        await db.SaveChangesAsync();
        return NoContent();
    }

    // ---------- Helpers ----------

    /// <summary>The job's invoices with their payments, for the quote detail.</summary>
    public static async Task<List<InvoiceDto>> InvoicesOf(KimcoDbContext db, FileUrlSigner signer, Guid quoteId)
    {
        var invoices = await db.Invoices.AsNoTracking().Where(i => i.QuoteId == quoteId)
            .Include(i => i.Payments).OrderBy(i => i.Date).ThenBy(i => i.CreatedAt).ToListAsync();
        var fileIds = invoices.Where(i => i.FileId != null).Select(i => i.FileId!.Value).ToList();
        var files = await db.Files.AsNoTracking().Where(f => fileIds.Contains(f.Id)).ToDictionaryAsync(f => f.Id, f => f.FileName);
        var userIds = invoices.SelectMany(i => i.Payments).Select(p => p.RegisteredById).Distinct().ToList();
        var users = await db.Users.AsNoTracking().Where(u => userIds.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => u.FullName);
        var batches = await db.WorkBatches.AsNoTracking().Where(b => b.QuoteId == quoteId).ToDictionaryAsync(b => b.Id, b => b.Number);

        return invoices.Select(i =>
        {
            var paid = i.Payments.Sum(p => p.Amount);
            return new InvoiceDto(i.Id, i.Number, i.Date, i.DueDate, i.Amount, paid, i.Amount - paid,
                i.FileId is { } f ? signer.Url(f) : null, i.FileId is { } g ? files.GetValueOrDefault(g) : null, i.Notes,
                i.Payments.OrderBy(p => p.Date).ThenBy(p => p.CreatedAt).Select(p => new PaymentDto(p.Id, p.InvoiceId, p.Date, p.Amount,
                    p.Method, p.Reference, p.Notes,
                    users.TryGetValue(p.RegisteredById, out var name) ? new UserRefDto(p.RegisteredById, name) : null)).ToList(),
                i.WorkBatchId, i.WorkBatchId is { } bid && batches.TryGetValue(bid, out var n) ? n : null);
        }).ToList();
    }

    /// <summary>Keeps Quote.Invoice* (used by lists, search and reports) in step with the job's invoices.</summary>
    private async Task SyncSummary(Guid quoteId)
    {
        var quote = await db.Quotes.FirstAsync(q => q.Id == quoteId);
        var invoices = await db.Invoices.Where(i => i.QuoteId == quoteId).OrderBy(i => i.Date).ToListAsync();
        var numbers = string.Join(", ", invoices.Select(i => i.Number));
        quote.InvoiceNumber = invoices.Count == 0 ? null : numbers.Length > 200 ? numbers[..200] : numbers;
        quote.InvoiceDate = invoices.Count == 0 ? null : invoices.Max(i => i.Date);
        quote.InvoiceAmount = invoices.Count == 0 ? null : invoices.Sum(i => i.Amount);
        quote.InvoiceFileId = invoices.LastOrDefault()?.FileId;
        await db.SaveChangesAsync();
    }

    /// <summary>Calendar dates are kept at 12:00 UTC so they show as the same day in Chile (UTC-3/-4).</summary>
    private static DateTime AtNoon(DateTime d) => DateTime.SpecifyKind(d.Date.AddHours(12), DateTimeKind.Utc);

    private static void Apply(Invoice i, string number, DateTime date, decimal amount, DateTime? dueDate, string? notes)
    {
        i.Number = number.Trim();
        i.Date = AtNoon(date);
        i.DueDate = dueDate is { } d ? AtNoon(d) : null;
        i.Amount = Math.Round(amount, 0);
        i.Notes = notes.Clean();
    }

    private ActionResult? Validate(string number, decimal amount, DateTime date, DateTime? dueDate, string? notes)
    {
        if (string.IsNullOrWhiteSpace(number) || number.Trim().Length > 40) return Invalid("number", "Ingresa el número de factura.");
        if (amount <= 0) return Invalid("amount", "Ingresa el monto facturado.");
        if (dueDate is { } d && d.Date < date.Date) return Invalid("dueDate", "El vencimiento no puede ser anterior a la fecha de la factura.");
        if (notes?.Length > 1000) return Invalid("notes", "Las observaciones son demasiado largas.");
        return null;
    }

    private async Task<Guid> SaveFile(IFormFile file, Guid quoteId)
    {
        var stored = await storage.SaveAsync(file, FileKind.Invoice, User.GetUserId());
        stored.QuoteId = quoteId;
        db.Files.Add(stored);
        return stored.Id;
    }

    private static string Money(decimal v) => $"${v:N0}".Replace(",", ".");

    private ActionResult Invalid(string field, string message) =>
        ValidationProblem(new ValidationProblemDetails(new Dictionary<string, string[]> { [field] = [message] }));
}
