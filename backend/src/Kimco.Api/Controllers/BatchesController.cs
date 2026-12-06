using Kimco.Api.Auth;
using Kimco.Api.Contracts;
using Kimco.Api.Infrastructure;
using Kimco.Domain.Sales;
using Kimco.Domain.Users;
using Kimco.Infrastructure.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Kimco.Api.Controllers;

/// <summary>
/// Partial deliveries ("avances"): the client's OC covers the whole job but the tires arrive in batches. Each batch fixes
/// what was finished (same prices as the quote), lets those tires be handed back and billed, and keeps the wheels it closed.
/// </summary>
[ApiController]
[Route("api")]
[Authorize]
public class BatchesController(KimcoDbContext db) : ControllerBase
{
    [HttpPost("quotes/{id:guid}/batches")]
    public async Task<IActionResult> Create(Guid id, CloseWorkRequest req)
    {
        if (!CanClose()) return Forbid();
        var quote = await db.Quotes.VisibleTo(User).Include(x => x.Lines).FirstOrDefaultAsync(x => x.Id == id);
        if (quote is null) return NotFound();
        if (!quote.Status.AcceptsWork())
            return Problem(statusCode: 409, title: "Solo se pueden registrar avances en una cotización aprobada o en curso.");
        if (quote.WorkDoneAt is not null)
            return Problem(statusCode: 409, title: "El trabajo ya tiene el cierre final. Corrige ese cierre en vez de agregar un avance.");
        if (Validate(quote, req) is { } invalid) return invalid;

        var number = (await db.WorkBatches.Where(b => b.QuoteId == id).MaxAsync(b => (int?)b.Number) ?? 0) + 1;
        var batch = new WorkBatch { QuoteId = id, Number = number, DoneAt = DateTime.UtcNow, DoneById = User.GetUserId() };
        Apply(batch, quote, req);
        db.WorkBatches.Add(batch);
        // The wheels registered so far and not yet in a batch belong to this one (per-batch client report).
        await db.SaveChangesAsync();
        var assigned = await db.WheelRecords.Where(w => w.QuoteId == id && w.WorkBatchId == null)
            .ExecuteUpdateAsync(s => s.SetProperty(w => w.WorkBatchId, batch.Id));

        quote.Status = QuoteStatus.InProgress;
        db.LogQuoteActivity(quote, User.GetUserId(), $"Avance parcial N° {number} cerrado",
            $"{Summary(batch, quote)} · {assigned} rueda{(assigned == 1 ? "" : "s")} registrada{(assigned == 1 ? "" : "s")}");
        await db.SaveChangesAsync();
        return Ok(new { batch.Id, batch.Number });
    }

    [HttpPut("batches/{id:guid}")]
    public async Task<IActionResult> Update(Guid id, CloseWorkRequest req)
    {
        if (!CanClose()) return Forbid();
        var batch = await db.WorkBatches.Include(b => b.Lines).Include(b => b.Materials).FirstOrDefaultAsync(b => b.Id == id);
        if (batch is null) return NotFound();
        var quote = await db.Quotes.VisibleTo(User).Include(x => x.Lines).FirstOrDefaultAsync(x => x.Id == batch.QuoteId);
        if (quote is null) return NotFound();
        if (!quote.Status.AcceptsWork()) return Problem(statusCode: 409, title: "El trabajo ya está completado.");
        if (await db.Invoices.AnyAsync(i => i.WorkBatchId == id))
            return Problem(statusCode: 409, title: $"El avance N° {batch.Number} ya está facturado. Quita la factura para corregirlo.");
        if (Validate(quote, req) is { } invalid) return invalid;

        db.WorkBatchLines.RemoveRange(batch.Lines);
        db.WorkBatchMaterials.RemoveRange(batch.Materials);
        batch.Lines.Clear();
        batch.Materials.Clear();
        Apply(batch, quote, req);
        foreach (var l in batch.Lines) db.WorkBatchLines.Add(l);
        foreach (var m in batch.Materials) db.WorkBatchMaterials.Add(m);
        batch.UpdatedAt = DateTime.UtcNow;
        if (await DeliveredBeyondAsync(quote, exceptBatch: batch) is { } msg) return Problem(statusCode: 409, title: msg);
        db.LogQuoteActivity(quote, User.GetUserId(), $"Avance parcial N° {batch.Number} corregido", Summary(batch, quote));
        await db.SaveChangesAsync();
        return NoContent();
    }

    /// <summary>Removes the latest batch (keeps numbering gap-free). Not once invoiced or once its tires were handed back.</summary>
    [HttpDelete("batches/{id:guid}")]
    public async Task<IActionResult> Delete(Guid id)
    {
        if (!CanClose()) return Forbid();
        var batch = await db.WorkBatches.FirstOrDefaultAsync(b => b.Id == id);
        if (batch is null) return NotFound();
        var quote = await db.Quotes.VisibleTo(User).FirstOrDefaultAsync(x => x.Id == batch.QuoteId);
        if (quote is null) return NotFound();
        if (!quote.Status.AcceptsWork()) return Problem(statusCode: 409, title: "El trabajo ya está completado.");
        if (await db.Invoices.AnyAsync(i => i.WorkBatchId == id))
            return Problem(statusCode: 409, title: $"El avance N° {batch.Number} está facturado. Quita la factura antes de eliminarlo.");
        if (await db.WorkBatches.AnyAsync(b => b.QuoteId == batch.QuoteId && b.Number > batch.Number))
            return Problem(statusCode: 409, title: "Solo se puede eliminar el último avance.");
        if (quote.WorkDoneAt is null)
        {
            var otherWheels = await db.WorkBatches.Where(b => b.QuoteId == batch.QuoteId && b.Id != id).SumAsync(b => (int?)b.Wheels) ?? 0;
            var delivered = await DeliveredAsync(quote.Id);
            if (delivered > otherWheels)
                return Problem(statusCode: 409, title: $"Ya se entregaron {delivered} neumáticos y sin este avance quedarían {otherWheels} cerrados. "
                    + "Corrige el avance en vez de eliminarlo.");
        }

        await db.WheelRecords.Where(w => w.WorkBatchId == id).ExecuteUpdateAsync(s => s.SetProperty(w => w.WorkBatchId, (Guid?)null));
        db.WorkBatches.Remove(batch); // lines and materials cascade
        db.LogQuoteActivity(quote, User.GetUserId(), $"Avance parcial N° {batch.Number} eliminado");
        await db.SaveChangesAsync();
        return NoContent();
    }

    /// <summary>
    /// Turns a final close that was done too early (the client will still send tires for the same OC) into batch N° 1:
    /// its quantities, materials and notes move to the batch, the wheels are assigned to it, the deliveries already made
    /// stay valid and the OC is open again for more batches. Only before any invoice and before any other batch.
    /// </summary>
    [HttpPost("quotes/{id:guid}/close-work/to-batch")]
    public async Task<IActionResult> FromFinalClose(Guid id)
    {
        if (!CanClose()) return Forbid();
        var quote = await db.Quotes.VisibleTo(User).Include(x => x.Lines).Include(x => x.Materials).FirstOrDefaultAsync(x => x.Id == id);
        if (quote is null) return NotFound();
        if (!quote.Status.AcceptsWork())
            return Problem(statusCode: 409, title: "El trabajo ya está completado. Quita la factura antes de convertir el cierre.");
        if (quote.WorkDoneAt is null)
            return Problem(statusCode: 409, title: "El trabajo no tiene cierre final que convertir.");
        if (await db.WorkBatches.AnyAsync(b => b.QuoteId == id))
            return Problem(statusCode: 409, title: "El trabajo ya tiene avances. Usa «Reabrir» o corrige el cierre final.");
        if (await db.Invoices.AnyAsync(i => i.QuoteId == id))
            return Problem(statusCode: 409, title: "El trabajo ya tiene facturas. Quítalas antes de convertir el cierre en avance.");

        var req = new CloseWorkRequest(
            quote.Lines.Select(l => new CloseWorkLineRequest(l.Id, l.FinalQuantity ?? l.Quantity)).ToList(),
            quote.Materials.OrderBy(m => m.SortOrder).Select(m => new CloseWorkMaterialRequest(m.Description, m.Quantity, m.Unit)).ToList(),
            quote.WorkNotes);
        if (Validate(quote, req) is { } invalid) return invalid;

        var batch = new WorkBatch { QuoteId = id, Number = 1, DoneAt = quote.WorkDoneAt.Value, DoneById = quote.WorkDoneById ?? User.GetUserId() };
        Apply(batch, quote, req);
        var delivered = await DeliveredAsync(id);
        if (batch.Wheels > 0 && delivered > batch.Wheels)
            return Problem(statusCode: 409, title: $"Se entregaron {delivered} neumáticos pero el cierre suma {batch.Wheels}. Corrige el cierre antes de convertirlo.");
        db.WorkBatches.Add(batch);

        // The OC is open again: no final quantities, materials or notes until the real final close.
        foreach (var l in quote.Lines)
        {
            l.FinalQuantity = null;
            l.FinalLineTotal = null;
        }
        quote.FinalSubtotal = quote.FinalTax = quote.FinalTotal = null;
        db.QuoteMaterials.RemoveRange(quote.Materials);
        quote.Materials.Clear();
        quote.WorkNotes = null;
        quote.WorkDoneAt = null;
        quote.WorkDoneById = null;
        quote.Status = QuoteStatus.InProgress;
        await db.SaveChangesAsync();
        var assigned = await db.WheelRecords.Where(w => w.QuoteId == id && w.WorkBatchId == null)
            .ExecuteUpdateAsync(s => s.SetProperty(w => w.WorkBatchId, batch.Id));

        db.LogQuoteActivity(quote, User.GetUserId(), "Cierre final convertido en avance parcial N° 1",
            $"{Summary(batch, quote)} · {assigned} rueda{(assigned == 1 ? "" : "s")} · la OC queda abierta para más avances");
        await db.SaveChangesAsync();
        return Ok(new { batch.Id, batch.Number });
    }

    // ---------- Shared rules (also used by quotes, work and finance) ----------

    /// <summary>The job's batches for the quote detail and (without prices) the field app.</summary>
    public static async Task<List<WorkBatchDto>> BatchesOf(KimcoDbContext db, Guid quoteId, IEnumerable<QuoteLine> lines)
    {
        var batches = await db.WorkBatches.AsNoTracking().Where(b => b.QuoteId == quoteId)
            .Include(b => b.Lines).Include(b => b.Materials).OrderBy(b => b.Number).ToListAsync();
        if (batches.Count == 0) return [];
        var ids = batches.Select(b => b.Id).ToList();
        var userIds = batches.Select(b => b.DoneById).Distinct().ToList();
        var users = await db.Users.AsNoTracking().Where(u => userIds.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => u.FullName);
        var wheelCounts = await db.WheelRecords.Where(w => w.WorkBatchId != null && ids.Contains(w.WorkBatchId.Value))
            .GroupBy(w => w.WorkBatchId!.Value).Select(g => new { g.Key, Count = g.Count() }).ToDictionaryAsync(g => g.Key, g => g.Count);
        var invoices = await db.Invoices.AsNoTracking().Where(i => i.WorkBatchId != null && ids.Contains(i.WorkBatchId.Value))
            .Select(i => new { BatchId = i.WorkBatchId!.Value, i.Id, i.Number }).ToListAsync();
        var lineById = lines.ToDictionary(l => l.Id);

        return batches.Select(b =>
        {
            var inv = invoices.FirstOrDefault(i => i.BatchId == b.Id);
            return new WorkBatchDto(b.Id, b.Number, b.DoneAt,
                users.TryGetValue(b.DoneById, out var name) ? new UserRefDto(b.DoneById, name) : null, b.Notes,
                b.Subtotal, b.Tax, b.Total, b.Wheels, wheelCounts.GetValueOrDefault(b.Id),
                b.Lines.Where(l => lineById.ContainsKey(l.QuoteLineId)).OrderBy(l => lineById[l.QuoteLineId].SortOrder)
                    .Select(l => new WorkBatchLineDto(l.QuoteLineId, lineById[l.QuoteLineId].Description, l.Quantity, l.LineTotal)).ToList(),
                b.Materials.OrderBy(m => m.SortOrder).Select(m => new QuoteMaterialDto(m.Id, m.Description, m.Quantity, m.Unit)).ToList(),
                inv?.Id, inv?.Number);
        }).ToList();
    }

    /// <summary>
    /// Completes the job once everything is settled: final workshop close done, no tires left with Kimco and the invoices
    /// cover the final amount. Lets a job billed in batches finish without an extra invoice. Call after saving.
    /// </summary>
    public static async Task<bool> TryCompleteAsync(KimcoDbContext db, Quote quote, Guid userId)
    {
        if (!quote.Status.AcceptsWork() || quote.WorkDoneAt is null) return false;
        if (await db.TiresWithKimcoAsync(quote.Id) > 0) return false;
        var invoiced = await db.Invoices.Where(i => i.QuoteId == quote.Id).SumAsync(i => (decimal?)i.Amount) ?? 0;
        if (invoiced <= 0 || invoiced < (quote.FinalTotal ?? quote.Total)) return false;
        quote.Status = QuoteStatus.Completed;
        quote.CompletedAt ??= DateTime.UtcNow;
        db.LogQuoteActivity(quote, userId, "Trabajo completado", "Cierre final hecho, neumáticos entregados y OC facturada.");
        await db.SaveChangesAsync();
        return true;
    }

    /// <summary>Tires handed back to the client so far.</summary>
    public static async Task<int> DeliveredAsync(KimcoDbContext db, Guid quoteId) =>
        await db.TireMovements.Where(m => m.QuoteId == quoteId && SalesQueries.Outbound.Contains(m.Type)).SumAsync(m => (int?)m.TireCount) ?? 0;

    private Task<int> DeliveredAsync(Guid quoteId) => DeliveredAsync(db, quoteId);

    /// <summary>With no final close, deliveries can't exceed the tires of the closed batches.</summary>
    private async Task<string?> DeliveredBeyondAsync(Quote quote, WorkBatch exceptBatch)
    {
        if (quote.WorkDoneAt is not null) return null;
        var others = await db.WorkBatches.Where(b => b.QuoteId == quote.Id && b.Id != exceptBatch.Id).SumAsync(b => (int?)b.Wheels) ?? 0;
        var delivered = await DeliveredAsync(quote.Id);
        var closed = others + exceptBatch.Wheels;
        return closed > 0 && delivered > closed
            ? $"Ya se entregaron {delivered} neumáticos; los avances no pueden sumar menos ({closed})."
            : null;
    }

    private bool CanClose() => User.HasPermission(Permissions.QuotesManage) || User.HasPermission(Permissions.FieldWork);

    private ActionResult? Validate(Quote quote, CloseWorkRequest req)
    {
        var ids = quote.Lines.Select(l => l.Id).ToHashSet();
        if (req.Lines.Any(l => !ids.Contains(l.LineId)))
            return ValidationProblem(new ValidationProblemDetails(new Dictionary<string, string[]> { ["lines"] = ["Hay líneas que no pertenecen a la cotización."] }));
        if (!req.Lines.Any(l => l.FinalQuantity > 0))
            return ValidationProblem(new ValidationProblemDetails(new Dictionary<string, string[]> { ["lines"] = ["Indica qué se terminó en este avance (al menos una cantidad)."] }));
        return null;
    }

    /// <summary>Quantities at the quote's prices, discounts and tax; wheels from each line's wheels per unit.</summary>
    private static void Apply(WorkBatch batch, Quote quote, CloseWorkRequest req)
    {
        var lines = quote.Lines.ToDictionary(l => l.Id);
        decimal wheels = 0;
        foreach (var r in req.Lines.Where(l => l.FinalQuantity > 0))
        {
            var ql = lines[r.LineId];
            var total = Math.Round(r.FinalQuantity * ql.UnitPrice * (1 - ql.DiscountPercent / 100m), 0, MidpointRounding.AwayFromZero);
            batch.Lines.Add(new WorkBatchLine { WorkBatchId = batch.Id, QuoteLineId = ql.Id, Quantity = r.FinalQuantity, LineTotal = total });
            if (ql.Wheels > 0 && ql.Quantity > 0) wheels += r.FinalQuantity * ql.Wheels / ql.Quantity;
        }
        var i = 0;
        foreach (var m in req.Materials.Where(m => !string.IsNullOrWhiteSpace(m.Description)))
            batch.Materials.Add(new WorkBatchMaterial { WorkBatchId = batch.Id, SortOrder = ++i, Description = m.Description!.Trim(), Quantity = m.Quantity, Unit = m.Unit.Clean() });
        batch.Notes = req.Notes.Clean();
        batch.Subtotal = batch.Lines.Sum(l => l.LineTotal);
        batch.Tax = Math.Round(batch.Subtotal * quote.TaxRate, 0, MidpointRounding.AwayFromZero);
        batch.Total = batch.Subtotal + batch.Tax;
        batch.Wheels = (int)Math.Round(wheels, MidpointRounding.AwayFromZero);
    }

    private static string Summary(WorkBatch b, Quote quote) =>
        $"{(b.Wheels > 0 ? $"{b.Wheels} neumáticos · " : "")}{Money(b.Total)} con IVA (OC {Money(quote.FinalTotal ?? quote.Total)})";

    private static string Money(decimal v) => $"${v:N0}".Replace(",", ".");
}
