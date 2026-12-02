using Kimco.Api.Auth;
using Kimco.Api.Contracts;
using Kimco.Api.Infrastructure;
using Kimco.Domain.Crm;
using Kimco.Domain.Sales;
using Kimco.Domain.Users;
using Kimco.Infrastructure.Data;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Kimco.Api.Controllers;

[ApiController]
[Route("api/quotes")]
public class QuotesController(KimcoDbContext db, FileStorage storage, FileUrlSigner signer, IConfiguration config) : ControllerBase
{
    private static readonly Dictionary<QuoteStatus, string> Labels = new()
    {
        [QuoteStatus.Draft] = "Borrador", [QuoteStatus.Sent] = "Enviada", [QuoteStatus.Approved] = "Aprobada",
        [QuoteStatus.Rejected] = "Rechazada", [QuoteStatus.InProgress] = "En curso", [QuoteStatus.Completed] = "Completada",
        [QuoteStatus.Cancelled] = "Anulada",
    };

    /// <summary>Allowed manual transitions. InProgress is set automatically by the first work; Completed by the invoice.</summary>
    private static readonly Dictionary<QuoteStatus, QuoteStatus[]> Transitions = new()
    {
        [QuoteStatus.Draft] = [QuoteStatus.Sent, QuoteStatus.Approved, QuoteStatus.Rejected, QuoteStatus.Cancelled],
        [QuoteStatus.Sent] = [QuoteStatus.Draft, QuoteStatus.Approved, QuoteStatus.Rejected, QuoteStatus.Cancelled],
        [QuoteStatus.Approved] = [QuoteStatus.Sent, QuoteStatus.Cancelled],
        [QuoteStatus.InProgress] = [QuoteStatus.Cancelled],
        [QuoteStatus.Rejected] = [QuoteStatus.Draft],
        [QuoteStatus.Cancelled] = [QuoteStatus.Draft],
        [QuoteStatus.Completed] = [],
    };

    private decimal TaxRate => config.GetValue("Sales:TaxRate", QuoteMath.DefaultTaxRate);

    [HttpGet]
    [HasPermission(Permissions.QuotesView)]
    public async Task<PagedResult<QuoteListItemDto>> List(string? q, QuoteStatus? status, Guid? clientId, bool? open,
        bool? partial, int page = 1, int pageSize = 25)
    {
        var query = db.Quotes.AsNoTracking().VisibleTo(User);
        if (!string.IsNullOrWhiteSpace(q))
        {
            var t = q.Trim().ToLower();
            var digits = new string(t.Where(char.IsDigit).ToArray());
            var number = int.TryParse(digits, out var n) ? n : -1;
            query = query.Where(x => x.Number == number || x.Client.Name.ToLower().Contains(t)
                || (x.Client.TradeName != null && x.Client.TradeName.ToLower().Contains(t))
                || (x.Title != null && x.Title.ToLower().Contains(t)) || (x.InvoiceNumber != null && x.InvoiceNumber.Contains(t)));
        }
        if (status is not null) query = query.Where(x => x.Status == status);
        if (open == true) query = query.Where(x => x.Status == QuoteStatus.Approved || x.Status == QuoteStatus.InProgress);
        if (clientId is not null) query = query.Where(x => x.ClientId == clientId);
        // OCs billed in partial deliveries that still have a balance to execute (no final close yet).
        if (partial == true) query = query.Where(x => x.Batches.Any() && x.WorkDoneAt == null
            && (x.Status == QuoteStatus.Approved || x.Status == QuoteStatus.InProgress));

        var total = await query.CountAsync();
        var items = await query.OrderByDescending(x => x.Number).Skip((page - 1) * pageSize).Take(pageSize).ToListItemsAsync();
        return new PagedResult<QuoteListItemDto>(items, total, page, pageSize);
    }

    [HttpGet("summary")]
    [HasPermission(Permissions.QuotesView)]
    public async Task<Dictionary<string, int>> Summary()
    {
        var visible = db.Quotes.AsNoTracking().VisibleTo(User);
        var counts = await visible.GroupBy(x => x.Status).Select(g => new { g.Key, Count = g.Count() }).ToListAsync();
        var result = Enum.GetValues<QuoteStatus>().ToDictionary(s => s.ToString(), s => counts.FirstOrDefault(c => c.Key == s)?.Count ?? 0);
        result["Partial"] = await visible.CountAsync(x => x.Batches.Any() && x.WorkDoneAt == null
            && (x.Status == QuoteStatus.Approved || x.Status == QuoteStatus.InProgress));
        return result;
    }

    [HttpGet("{id:guid}")]
    [HasPermission(Permissions.QuotesView)]
    public async Task<ActionResult<QuoteDetailDto>> Get(Guid id)
    {
        var q = await db.Quotes.AsNoTracking().VisibleTo(User)
            .Include(x => x.Client).Include(x => x.Contact).Include(x => x.Owner).Include(x => x.Lines).Include(x => x.Materials).Include(x => x.Expenses)
            .FirstOrDefaultAsync(x => x.Id == id);
        if (q is null) return NotFound();

        var activities = await db.Activities.AsNoTracking().Where(a => a.QuoteId == id)
            .OrderByDescending(a => a.OccurredAt).ToDtos().ToListAsync();
        var followUps = await db.FollowUps.AsNoTracking().Where(f => f.QuoteId == id)
            .OrderBy(f => f.Status != FollowUpStatus.Pending).ThenBy(f => f.DueAt).ToDtos().ToListAsync();
        var appointments = (await db.Appointments.AsNoTracking().Where(a => a.QuoteId == id)
            .OrderBy(a => a.ScheduledAt).ToDtos().ToListAsync()).WithCodes();
        var wheelsDone = await db.WheelRecords.CountAsync(w => w.QuoteId == id);
        var (received, delivered, stage) = await db.JobStateAsync(q);

        var invoices = await FinanceController.InvoicesOf(db, signer, id);
        var batches = await BatchesController.BatchesOf(db, id, q.Lines);

        AcceptanceDto? acceptance = null;
        if (q.Fulfillment is { } mode)
        {
            var file = q.CustomerDocFileId is { } fid ? await db.Files.AsNoTracking().FirstOrDefaultAsync(f => f.Id == fid) : null;
            acceptance = new AcceptanceDto(mode, q.CustomerDocType, q.CustomerDocNumber,
                file is null ? null : signer.Url(file.Id), file?.FileName);
        }

        WorkCloseDto? workClose = null;
        if (q.WorkDoneAt is { } doneAt)
        {
            var by = q.WorkDoneById is { } uid
                ? await db.Users.AsNoTracking().Where(u => u.Id == uid).Select(u => new UserRefDto(u.Id, u.FullName)).FirstOrDefaultAsync()
                : null;
            workClose = new WorkCloseDto(doneAt, by, q.WorkNotes, q.FinalSubtotal ?? q.Subtotal, q.FinalTax ?? q.Tax, q.FinalTotal ?? q.Total,
                q.Materials.OrderBy(m => m.SortOrder).Select(m => new QuoteMaterialDto(m.Id, m.Description, m.Quantity, m.Unit)).ToList());
        }

        return new QuoteDetailDto(q.Id, q.Number, SalesQueries.QuoteCode(q.Number), q.Client.ToRef(),
            q.Contact is null ? null : new ContactDto(q.Contact.Id, q.Contact.FullName, q.Contact.Position, q.Contact.Email, q.Contact.Phone, q.Contact.IsPrimary),
            q.Owner is null ? null : new UserRefDto(q.Owner.Id, q.Owner.FullName),
            q.Status, q.IssueDate, q.ValidUntil, q.Title, q.Notes, q.Terms, q.Subtotal, q.TaxRate, q.Tax, q.Total,
            q.ExpectedWheels, wheelsDone, received - delivered, q.SentAt, q.ApprovedAt, q.CompletedAt, invoices,
            q.Lines.OrderBy(l => l.SortOrder).Select(l => new QuoteLineDto(l.Id, l.ProductId, l.Description, l.Quantity, l.Unit,
                l.UnitPrice, l.DiscountPercent, l.LineTotal, l.Wheels, l.FinalQuantity, l.FinalLineTotal)).ToList(),
            activities, followUps, appointments,
            stage, q.StatusReason, acceptance, received, delivered, workClose,
            q.Expenses.OrderBy(x => x.SortOrder).Select(x => new ExpenseDto(x.Id, x.Concept, x.Quantity, x.UnitCost, x.Total)).ToList(),
            batches);
    }

    private static readonly string[] DocTypes = ["Orden de compra", "SOLPED", "HES", "Contrato", "Otro"];

    /// <summary>
    /// The client accepts: records how the tires arrive and the document the client requires to start (OC, SOLPED…).
    /// On a draft/sent quote it approves it; on an approved job it corrects the acceptance data.
    /// </summary>
    [HttpPost("{id:guid}/accept")]
    [HasPermission(Permissions.QuotesApprove)]
    [RequestSizeLimit(FileStorage.MaxBytes + 1024 * 1024)]
    public async Task<IActionResult> Accept(Guid id, [FromForm] FulfillmentMode fulfillment, [FromForm] string? docType,
        [FromForm] string? docNumber, [FromForm] string? comment, IFormFile? file)
    {
        var quote = await db.Quotes.VisibleTo(User).FirstOrDefaultAsync(x => x.Id == id);
        if (quote is null) return NotFound();
        var approving = quote.Status is QuoteStatus.Draft or QuoteStatus.Sent;
        if (!approving && !quote.Status.AcceptsWork())
            return Problem(statusCode: 409, title: $"No se puede aceptar una cotización «{Labels[quote.Status]}».");
        if (approving && quote.Total <= 0)
            return Problem(statusCode: 409, title: "La cotización no tiene montos. Agrega al menos una línea antes de aprobarla.");

        docType = docType.Clean();
        docNumber = docNumber.Clean();
        if (docType is not null && !DocTypes.Contains(docType))
            return Invalid("docType", "Tipo de documento no válido.");
        if (docType is not null && docNumber is null)
            return Invalid("docNumber", $"Ingresa el número de {docType}.");
        if (docNumber is { Length: > 60 }) return Invalid("docNumber", "Máximo 60 caracteres.");
        if (file is not null && FileStorage.Validate(file, FileKind.CustomerDocument) is { } fileError)
            return Invalid("file", fileError);

        if (file is not null)
        {
            var stored = await storage.SaveAsync(file, FileKind.CustomerDocument, User.GetUserId());
            stored.QuoteId = quote.Id;
            db.Files.Add(stored);
            quote.CustomerDocFileId = stored.Id;
        }
        if (docType is null) quote.CustomerDocFileId = null; // "no document required"
        quote.Fulfillment = fulfillment;
        quote.CustomerDocType = docType;
        quote.CustomerDocNumber = docType is null ? null : docNumber;

        var mode = fulfillment == FulfillmentMode.Pickup ? "retiro en cliente" : "cliente deja en taller";
        var doc = docType is null ? "sin documento del cliente" : $"{docType} N° {docNumber}";
        if (approving)
        {
            db.LogQuoteActivity(quote, User.GetUserId(), $"{Labels[quote.Status]} → Aprobada ({mode}, {doc})", comment.Clean());
            quote.Status = QuoteStatus.Approved;
            quote.ApprovedAt = DateTime.UtcNow;
            quote.StatusReason = null;
        }
        else
        {
            db.LogQuoteActivity(quote, User.GetUserId(), $"Datos de aceptación actualizados ({mode}, {doc})", comment.Clean());
        }
        await db.SaveChangesAsync();
        return NoContent();
    }

    /// <summary>
    /// The workshop finishes the work: final quantity per line (more or fewer tires may have come in), materials used
    /// and notes. Computes the final amount to invoice. Can be repeated to correct it until the job is invoiced.
    /// </summary>
    [HttpPost("{id:guid}/close-work")]
    public async Task<IActionResult> CloseWork(Guid id, CloseWorkRequest req)
    {
        if (!User.HasPermission(Permissions.QuotesManage) && !User.HasPermission(Permissions.FieldWork)) return Forbid();
        var quote = await db.Quotes.VisibleTo(User).Include(x => x.Lines).Include(x => x.Materials).FirstOrDefaultAsync(x => x.Id == id);
        if (quote is null) return NotFound();
        if (!quote.Status.AcceptsWork())
            return Problem(statusCode: 409, title: "Solo se puede cerrar el trabajo de una cotización aprobada o en curso.");
        var byId = req.Lines.ToDictionary(l => l.LineId);
        if (byId.Keys.Except(quote.Lines.Select(l => l.Id)).Any())
            return Invalid("lines", "Hay líneas que no pertenecen a la cotización.");

        var reclose = quote.WorkDoneAt is not null;
        foreach (var l in quote.Lines)
            l.FinalQuantity = byId.TryGetValue(l.Id, out var f) ? f.FinalQuantity : l.Quantity;
        QuoteMath.RecalculateFinal(quote);

        db.QuoteMaterials.RemoveRange(quote.Materials);
        quote.Materials.Clear();
        var i = 0;
        foreach (var m in req.Materials.Where(m => !string.IsNullOrWhiteSpace(m.Description)))
        {
            var material = new QuoteMaterial { QuoteId = quote.Id, SortOrder = ++i, Description = m.Description!.Trim(), Quantity = m.Quantity, Unit = m.Unit.Clean() };
            quote.Materials.Add(material);
            db.QuoteMaterials.Add(material);
        }
        quote.WorkNotes = req.Notes.Clean();
        quote.WorkDoneAt ??= DateTime.UtcNow;
        quote.WorkDoneById = User.GetUserId();
        quote.Status = QuoteStatus.InProgress;

        var diff = quote.FinalTotal - quote.Total;
        db.LogQuoteActivity(quote, User.GetUserId(),
            reclose ? "Cierre de taller corregido" : "Trabajo de taller terminado",
            $"Total final: {Money(quote.FinalTotal ?? 0)}" + (diff == 0 ? " (igual a lo cotizado)" : $" ({(diff > 0 ? "+" : "−")}{Money(Math.Abs(diff ?? 0))} vs. cotizado)")
                + (quote.Materials.Count > 0 ? $" · Materiales: {string.Join(", ", quote.Materials.Select(m => $"{m.Description} {m.Quantity:0.##} {m.Unit}".Trim()))}" : ""));
        await db.SaveChangesAsync();
        // Billed in batches: the final close may be the last step (everything delivered and invoiced already).
        await BatchesController.TryCompleteAsync(db, quote, User.GetUserId());
        return NoContent();
    }

    /// <summary>Reopens the workshop work (e.g. something was missing). Not possible once tires were delivered or invoiced.</summary>
    [HttpDelete("{id:guid}/close-work")]
    public async Task<IActionResult> ReopenWork(Guid id)
    {
        if (!User.HasPermission(Permissions.QuotesManage) && !User.HasPermission(Permissions.FieldWork)) return Forbid();
        var quote = await db.Quotes.VisibleTo(User).FirstOrDefaultAsync(x => x.Id == id);
        if (quote is null) return NotFound();
        if (quote.WorkDoneAt is null) return NoContent();
        if (!quote.Status.AcceptsWork()) return Problem(statusCode: 409, title: "El trabajo ya está facturado. Quita la factura para reabrirlo.");
        var delivered = await BatchesController.DeliveredAsync(db, id);
        var batchWheels = await db.WorkBatches.Where(b => b.QuoteId == id).SumAsync(b => (int?)b.Wheels) ?? 0;
        if (delivered > 0 && delivered > batchWheels)
            return Problem(statusCode: 409, title: "Ya hay neumáticos entregados. Corrige el cierre con «Editar cierre» en vez de reabrirlo.");
        quote.WorkDoneAt = null;
        quote.WorkDoneById = null;
        db.LogQuoteActivity(quote, User.GetUserId(), "Trabajo de taller reabierto");
        await db.SaveChangesAsync();
        return NoContent();
    }

    private static string Money(decimal v) => $"${v:N0}".Replace(",", ".");

    private ActionResult Invalid(string field, string message) =>
        ValidationProblem(new ValidationProblemDetails(new Dictionary<string, string[]> { [field] = [message] }));

    [HttpPost]
    [HasPermission(Permissions.QuotesManage)]
    public async Task<ActionResult<QuoteDetailDto>> Create(SaveQuoteRequest req)
    {
        var quote = new Quote { OwnerId = req.OwnerId ?? User.GetUserId(), IssueDate = req.IssueDate ?? DateTime.UtcNow };
        if (await Apply(quote, req) is { } invalid) return invalid;
        db.Quotes.Add(quote);
        await db.SaveChangesAsync();
        await db.Entry(quote).ReloadAsync(); // picks up the Number assigned by the database sequence
        db.LogQuoteActivity(quote, User.GetUserId(), $"Cotización {SalesQueries.QuoteCode(quote.Number)} creada", type: ActivityType.Note);
        await db.SaveChangesAsync();
        return CreatedAtAction(nameof(Get), new { id = quote.Id }, (await Get(quote.Id)).Value);
    }

    [HttpPut("{id:guid}")]
    [HasPermission(Permissions.QuotesManage)]
    public async Task<IActionResult> Update(Guid id, SaveQuoteRequest req)
    {
        var quote = await db.Quotes.VisibleTo(User).Include(x => x.Lines).FirstOrDefaultAsync(x => x.Id == id);
        if (quote is null) return NotFound();
        if (quote.Status is not (QuoteStatus.Draft or QuoteStatus.Sent))
            return Problem(statusCode: 409, title: "Solo se pueden editar cotizaciones en borrador o enviadas. Vuelve a borrador para modificarla.");

        db.QuoteLines.RemoveRange(quote.Lines);
        quote.Lines.Clear();
        if (await Apply(quote, req) is { } invalid) return invalid;
        if (req.OwnerId is not null) quote.OwnerId = req.OwnerId;
        if (req.IssueDate is not null) quote.IssueDate = req.IssueDate.Value;
        await db.SaveChangesAsync();
        return NoContent();
    }

    [HttpPost("{id:guid}/status")]
    [HasPermission(Permissions.QuotesManage)]
    public async Task<IActionResult> ChangeStatus(Guid id, ChangeQuoteStatusRequest req)
    {
        var quote = await db.Quotes.VisibleTo(User).FirstOrDefaultAsync(x => x.Id == id);
        if (quote is null) return NotFound();
        if (quote.Status == req.Status) return NoContent();
        if (!Transitions[quote.Status].Contains(req.Status))
            return Problem(statusCode: 409, title: $"No se puede pasar de «{Labels[quote.Status]}» a «{Labels[req.Status]}».");
        if (req.Status is QuoteStatus.Approved or QuoteStatus.Rejected && !User.HasPermission(Permissions.QuotesApprove))
            return Problem(statusCode: 403, title: "No tienes permiso para aprobar o rechazar cotizaciones.");
        if (req.Status == QuoteStatus.Approved && quote.Total <= 0)
            return Problem(statusCode: 409, title: "La cotización no tiene montos. Agrega al menos una línea antes de aprobarla.");
        if (req.Status == QuoteStatus.Draft && quote.Status == QuoteStatus.Cancelled
            && await db.WheelRecords.AnyAsync(w => w.QuoteId == id))
            return Problem(statusCode: 409, title: "La cotización tiene trabajo registrado; no puede volver a borrador.");

        if (req.Status is QuoteStatus.Rejected or QuoteStatus.Cancelled && req.Comment.Clean() is null)
            return Invalid("comment", req.Status == QuoteStatus.Rejected
                ? "Indica por qué el cliente rechazó la cotización." : "Indica el motivo de la anulación.");

        var now = DateTime.UtcNow;
        if (req.Status == QuoteStatus.Sent) quote.SentAt ??= now;
        if (req.Status == QuoteStatus.Approved)
        {
            quote.ApprovedAt = now;
            quote.Fulfillment ??= FulfillmentMode.Pickup; // the UI uses /accept, which asks for it
        }
        quote.StatusReason = req.Status is QuoteStatus.Rejected or QuoteStatus.Cancelled ? req.Comment.Clean() : null;
        db.LogQuoteActivity(quote, User.GetUserId(), $"{Labels[quote.Status]} → {Labels[req.Status]}", req.Comment.Clean());
        quote.Status = req.Status;
        await db.SaveChangesAsync();
        return NoContent();
    }

    /// <summary>Replaces the job's expenses (concept, quantity, net unit cost) used to value it. Blank concepts are skipped.</summary>
    [HttpPut("{id:guid}/expenses")]
    [HasPermission(Permissions.QuotesManage)]
    public async Task<IActionResult> SaveExpenses(Guid id, SaveExpensesRequest req)
    {
        var quote = await db.Quotes.VisibleTo(User).Include(x => x.Expenses).FirstOrDefaultAsync(x => x.Id == id);
        if (quote is null) return NotFound();
        if (quote.Status is QuoteStatus.Rejected or QuoteStatus.Cancelled)
            return Problem(statusCode: 409, title: "No se pueden registrar gastos en una cotización rechazada o anulada.");

        db.QuoteExpenses.RemoveRange(quote.Expenses);
        quote.Expenses.Clear();
        var order = 0;
        foreach (var e in req.Expenses.Where(e => !string.IsNullOrWhiteSpace(e.Concept)))
        {
            var expense = new QuoteExpense
            {
                QuoteId = id, SortOrder = order++, Concept = e.Concept!.Trim(), Quantity = e.Quantity, UnitCost = Math.Round(e.UnitCost, 0),
                Total = Math.Round(e.Quantity * e.UnitCost, 0),
            };
            quote.Expenses.Add(expense);
            db.QuoteExpenses.Add(expense);
        }
        quote.UpdatedAt = DateTime.UtcNow;
        db.LogQuoteActivity(quote, User.GetUserId(), $"Gastos actualizados: {Money(quote.Expenses.Sum(x => x.Total))}",
            quote.Expenses.Count == 0 ? null : string.Join(", ", quote.Expenses.Select(x => $"{x.Concept} {Money(x.Total)}")));
        await db.SaveChangesAsync();
        return NoContent();
    }

    [HttpPost("{id:guid}/activities")]
    [HasPermission(Permissions.QuotesManage)]
    public async Task<ActionResult<ActivityDto>> AddActivity(Guid id, CreateActivityRequest req)
    {
        var quote = await db.Quotes.VisibleTo(User).FirstOrDefaultAsync(x => x.Id == id);
        if (quote is null) return NotFound();
        var a = new Activity
        {
            QuoteId = id, ClientId = quote.ClientId, Type = req.Type, Subject = req.Subject.Clean(), Body = req.Body.Trim(),
            OccurredAt = req.OccurredAt ?? DateTime.UtcNow, AuthorId = User.GetUserId(), ContactId = req.ContactId,
        };
        db.Activities.Add(a);
        await db.SaveChangesAsync();
        return await db.Activities.Where(x => x.Id == a.Id).ToDtos().FirstAsync();
    }

    /// <summary>Only empty drafts can be deleted; anything else is cancelled to keep the history.</summary>
    [HttpDelete("{id:guid}")]
    [HasPermission(Permissions.QuotesManage)]
    public async Task<IActionResult> Delete(Guid id)
    {
        var quote = await db.Quotes.VisibleTo(User).FirstOrDefaultAsync(x => x.Id == id);
        if (quote is null) return NotFound();
        if (quote.Status != QuoteStatus.Draft || await db.WheelRecords.AnyAsync(w => w.QuoteId == id)
            || await db.TireMovements.AnyAsync(m => m.QuoteId == id))
            return Problem(statusCode: 409, title: "Solo se pueden eliminar borradores sin trabajo registrado. Anúlala en su lugar.");

        await db.Activities.Where(a => a.QuoteId == id).ExecuteDeleteAsync();
        await db.FollowUps.Where(f => f.QuoteId == id).ExecuteDeleteAsync();
        await db.Appointments.Where(a => a.QuoteId == id).ExecuteUpdateAsync(s => s.SetProperty(a => a.QuoteId, (Guid?)null));
        db.Quotes.Remove(quote);
        await db.SaveChangesAsync();
        return NoContent();
    }

    private async Task<ActionResult?> Apply(Quote quote, SaveQuoteRequest req)
    {
        if (req.Lines.Count == 0)
            return ValidationProblem(new ValidationProblemDetails(new Dictionary<string, string[]> { ["lines"] = ["Agrega al menos una línea."] }));
        if (!await db.Clients.AnyAsync(c => c.Id == req.ClientId))
            return ValidationProblem(new ValidationProblemDetails(new Dictionary<string, string[]> { ["clientId"] = ["El cliente no existe."] }));
        if (req.ContactId is not null && !await db.ClientContacts.AnyAsync(k => k.Id == req.ContactId && k.ClientId == req.ClientId))
            return ValidationProblem(new ValidationProblemDetails(new Dictionary<string, string[]> { ["contactId"] = ["El contacto no pertenece al cliente."] }));

        var productIds = req.Lines.Where(l => l.ProductId is not null).Select(l => l.ProductId!.Value).Distinct().ToList();
        var products = await db.Products.Where(p => productIds.Contains(p.Id)).ToDictionaryAsync(p => p.Id);
        if (products.Count != productIds.Count)
            return ValidationProblem(new ValidationProblemDetails(new Dictionary<string, string[]> { ["lines"] = ["Hay productos que ya no existen."] }));

        quote.ClientId = req.ClientId;
        quote.ContactId = req.ContactId;
        quote.Title = req.Title.Clean();
        quote.ValidUntil = req.ValidUntil;
        quote.Notes = req.Notes.Clean();
        quote.Terms = req.Terms.Clean();
        var i = 0;
        foreach (var l in req.Lines)
        {
            var product = l.ProductId is { } pid ? products[pid] : null;
            var line = new QuoteLine
            {
                SortOrder = ++i,
                ProductId = product?.Id,
                Product = product,
                Description = l.Description.Trim(),
                Quantity = l.Quantity,
                Unit = product?.Unit ?? ProductUnit.Unit,
                UnitPrice = Math.Round(l.UnitPrice, 0),
                DiscountPercent = l.DiscountPercent,
            };
            quote.Lines.Add(line);
            // Lines get their Guid on construction; on an already-tracked quote EF would take them for existing
            // rows (UPDATE → 0 rows affected). Mark them as new explicitly.
            if (db.Entry(quote).State != EntityState.Detached) db.QuoteLines.Add(line);
        }
        QuoteMath.Recalculate(quote, TaxRate);
        return null;
    }
}
