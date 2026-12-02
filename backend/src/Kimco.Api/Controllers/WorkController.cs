using Kimco.Api.Auth;
using Kimco.Api.Contracts;
using Kimco.Api.Infrastructure;
using Kimco.Domain.Crm;
using Kimco.Domain.Sales;
using Kimco.Domain.Users;
using Kimco.Infrastructure.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Kimco.Api.Controllers;

/// <summary>Work done on a job: tire movements (counted, photographed) and each wheel worked on.</summary>
[ApiController]
[Route("api")]
[Authorize]
public class WorkController(KimcoDbContext db, FileStorage storage, FileUrlSigner signer) : ControllerBase
{
    private static readonly Dictionary<MovementType, string> MovementLabels = new()
    {
        [MovementType.PickupAtClient] = "Retiro en cliente", [MovementType.ReceivedAtWorkshop] = "Recepción en taller",
        [MovementType.WorkOnSite] = "Trabajo en terreno", [MovementType.DeliveredToClient] = "Entrega al cliente",
        [MovementType.CollectedAtWorkshop] = "Cliente retira en taller",
    };

    [HttpGet("quotes/{id:guid}/work")]
    public async Task<ActionResult<JobWorkDto>> Work(Guid id)
    {
        if (!User.CanSeeWork()) return Forbid();
        var q = await db.Quotes.AsNoTracking().VisibleTo(User).Include(x => x.Client).Include(x => x.Lines).Include(x => x.Materials)
            .FirstOrDefaultAsync(x => x.Id == id);
        if (q is null) return NotFound();

        var wheels = await db.WheelRecords.AsNoTracking().Where(w => w.QuoteId == id).WithDetails()
            .OrderByDescending(w => w.WorkedAt).ToListAsync();
        var movements = await db.TireMovements.AsNoTracking().Where(m => m.QuoteId == id).WithDetails()
            .OrderByDescending(m => m.OccurredAt).ToListAsync();
        var vehicles = await db.Vehicles.AsNoTracking().Where(v => v.ClientId == q.ClientId).OrderBy(v => v.Plate)
            .Select(v => new { V = v, Done = db.WheelRecords.Count(w => w.VehicleId == v.Id) }).ToListAsync();
        // Products of this quote first (what's being installed), then the rest of the active wheel products.
        var quoteProductIds = await db.QuoteLines.Where(l => l.QuoteId == id && l.ProductId != null).Select(l => l.ProductId!.Value).ToListAsync();
        var products = await db.Products.AsNoTracking().Where(p => p.IsActive && (p.CountsWheels || quoteProductIds.Contains(p.Id)))
            .ToListAsync();
        var appointments = (await db.Appointments.AsNoTracking().Where(a => a.QuoteId == id).OrderBy(a => a.ScheduledAt)
            .ToDtos().ToListAsync()).WithCodes();

        var withKimco = movements.Sum(m => SalesQueries.Inbound.Contains(m.Type) ? m.TireCount
            : SalesQueries.Outbound.Contains(m.Type) ? -m.TireCount : 0);
        var started = wheels.Count > 0 || movements.Any(m => SalesQueries.Inbound.Contains(m.Type) || m.Type == MovementType.WorkOnSite);

        // What the workshop needs to close the job from the field app (quantities, not prices).
        FieldWorkCloseDto? workClose = null;
        if (q.WorkDoneAt is { } doneAt)
        {
            var by = q.WorkDoneById is { } uid
                ? await db.Users.AsNoTracking().Where(u => u.Id == uid).Select(u => new UserRefDto(u.Id, u.FullName)).FirstOrDefaultAsync()
                : null;
            workClose = new FieldWorkCloseDto(doneAt, by, q.WorkNotes,
                q.Materials.OrderBy(m => m.SortOrder).Select(m => new QuoteMaterialDto(m.Id, m.Description, m.Quantity, m.Unit)).ToList());
        }
        var batches = (await BatchesController.BatchesOf(db, id, q.Lines)).Select(b => new FieldBatchDto(b.Id, b.Number, b.DoneAt, b.Wheels,
            b.Notes, b.Lines.Select(l => new FieldBatchLineDto(l.QuoteLineId, l.Quantity)).ToList(), b.Materials, b.InvoiceId is not null)).ToList();
        var materialNames = await db.Products.AsNoTracking().Where(p => p.IsActive && !p.CountsWheels).OrderBy(p => p.Name)
            .Select(p => p.Name).ToListAsync();

        return new JobWorkDto(q.Id, SalesQueries.QuoteCode(q.Number), q.Status, q.Client.ToRef(), q.Title,
            q.ExpectedWheels, wheels.Count, withKimco,
            JobStages.Of(q.Status, q.Fulfillment, started, q.WorkDoneAt != null, withKimco), q.Fulfillment,
            wheels.Select(w => w.ToDto(signer)).ToList(),
            movements.Select(m => m.ToDto(signer)).ToList(),
            vehicles.Select(v => v.V.ToDto(v.Done)).ToList(),
            products.OrderByDescending(p => quoteProductIds.Contains(p.Id)).ThenBy(p => p.Name).Select(p => p.ToDto()).ToList(),
            appointments,
            q.Lines.OrderBy(l => l.SortOrder).Select(l => new WorkLineDto(l.Id, l.Description, l.Quantity, l.Unit, l.Wheels, l.FinalQuantity)).ToList(),
            workClose, materialNames, batches);
    }

    // ---------- Wheels ----------

    [HttpPost("quotes/{id:guid}/wheels")]
    [HasPermission(Permissions.FieldWork)]
    public async Task<ActionResult<WheelRecordDto>> AddWheel(Guid id, SaveWheelRequest req)
    {
        var q = await OpenQuote(id);
        if (q.Error is not null) return q.Error;

        var w = new WheelRecord { QuoteId = id, ClientId = q.Quote!.ClientId, WorkedById = User.GetUserId() };
        if (await ApplyWheel(w, req, q.Quote.ClientId) is { } invalid) return invalid;
        db.WheelRecords.Add(w);
        StartJob(q.Quote);
        await db.SaveChangesAsync();
        return await WheelDto(w.Id);
    }

    [HttpPut("wheels/{id:guid}")]
    [HasPermission(Permissions.FieldWork)]
    public async Task<ActionResult<WheelRecordDto>> UpdateWheel(Guid id, SaveWheelRequest req)
    {
        var w = await db.WheelRecords.FirstOrDefaultAsync(x => x.Id == id);
        if (w is null) return NotFound();
        if ((await OpenQuote(w.QuoteId)).Error is { } err) return err;
        if (await ApplyWheel(w, req, w.ClientId) is { } invalid) return invalid;
        await db.SaveChangesAsync();
        return await WheelDto(id);
    }

    [HttpDelete("wheels/{id:guid}")]
    [HasPermission(Permissions.FieldWork)]
    public async Task<IActionResult> DeleteWheel(Guid id)
    {
        var w = await db.WheelRecords.Include(x => x.Photos).FirstOrDefaultAsync(x => x.Id == id);
        if (w is null) return NotFound();
        if ((await OpenQuote(w.QuoteId)).Error is { } err) return err;
        foreach (var p in w.Photos) { storage.Delete(p); db.Files.Remove(p); }
        db.WheelRecords.Remove(w);
        await db.SaveChangesAsync();
        return NoContent();
    }

    [HttpPost("wheels/{id:guid}/photos")]
    [HasPermission(Permissions.FieldWork)]
    [RequestSizeLimit(FileStorage.MaxBytes + 1024 * 1024)]
    public async Task<ActionResult<PhotoDto>> AddWheelPhoto(Guid id, IFormFile file)
    {
        var w = await db.WheelRecords.FirstOrDefaultAsync(x => x.Id == id);
        if (w is null) return NotFound();
        if ((await OpenQuote(w.QuoteId)).Error is { } err) return err;
        return await SavePhoto(file, f => f.WheelRecordId = id);
    }

    // ---------- Movements ----------

    [HttpPost("quotes/{id:guid}/movements")]
    [HasPermission(Permissions.FieldWork)]
    public async Task<ActionResult<MovementDto>> AddMovement(Guid id, CreateMovementRequest req)
    {
        var q = await OpenQuote(id);
        if (q.Error is not null) return q.Error;
        if (SalesQueries.Outbound.Contains(req.Type) && q.Quote!.WorkDoneAt is null)
        {
            // Partial deliveries: only the tires of the batches (avances) closed so far can go back.
            var batches = await db.WorkBatches.Where(b => b.QuoteId == id).Select(b => b.Wheels).ToListAsync();
            if (batches.Count == 0)
                return Problem(statusCode: 409,
                    title: "Antes de entregar, el taller debe cerrar el trabajo o registrar un avance parcial con lo terminado.");
            var closed = batches.Sum();
            var delivered = await BatchesController.DeliveredAsync(db, id);
            if (closed > 0 && delivered + req.TireCount > closed)
                return Problem(statusCode: 409, title: $"Los avances cerrados suman {closed} neumáticos y ya se entregaron {delivered}. "
                    + "Registra un nuevo avance con lo terminado antes de entregar más.");
        }
        if (SalesQueries.Outbound.Contains(req.Type))
        {
            // Never hand back more than Kimco holds: also stops a repeated delivery (double tap, retry after a timeout).
            var held = await db.TiresWithKimcoAsync(id);
            if (req.TireCount > held)
                return Problem(statusCode: 409, title: held <= 0
                    ? "Este trabajo ya no tiene neumáticos en Kimco: la entrega ya fue registrada. Revisa los movimientos."
                    : $"Kimco tiene {held} neumático{(held == 1 ? "" : "s")} de este trabajo; no se pueden entregar {req.TireCount}.");
        }
        if (SalesQueries.Inbound.Contains(req.Type))
        {
            // Tires enter a job one way: picked up at the client OR dropped off at the workshop. Registering both
            // for the same tires (driver's pickup + workshop's reception) would count them twice.
            var other = req.Type == MovementType.PickupAtClient ? MovementType.ReceivedAtWorkshop : MovementType.PickupAtClient;
            var otherCount = await db.TireMovements.Where(m => m.QuoteId == id && m.Type == other).SumAsync(m => m.TireCount);
            if (otherCount > 0)
                return Problem(statusCode: 409, title: $"Estos neumáticos ya entraron con «{MovementLabels[other]}» ({otherCount}). "
                    + "No registres la misma entrada dos veces; si la cantidad cambió, corrige o elimina ese movimiento.");
        }
        // Same movement again within minutes is a double tap or a retry after a slow connection, not a second trip.
        var since = DateTime.UtcNow.AddMinutes(-15);
        var twin = await db.TireMovements.Where(m => m.QuoteId == id && m.Type == req.Type && m.TireCount == req.TireCount && m.CreatedAt >= since)
            .Select(m => (DateTime?)m.CreatedAt).FirstOrDefaultAsync();
        if (twin is not null && req.Type != MovementType.WorkOnSite)
            return Problem(statusCode: 409, title: $"Este movimiento ya se registró hace {Math.Max(1, (int)(DateTime.UtcNow - twin.Value).TotalMinutes)} min "
                + $"({MovementLabels[req.Type].ToLowerInvariant()}, {req.TireCount} neumáticos). Revisa los movimientos antes de repetirlo.");

        Appointment? appointment = null;
        if (req.AppointmentId is { } aid)
        {
            appointment = await db.Appointments.FirstOrDefaultAsync(a => a.Id == aid && a.ClientId == q.Quote!.ClientId);
            if (appointment is null) return Problem(statusCode: 400, title: "La cita indicada no corresponde a este cliente.");
        }

        var m = new TireMovement
        {
            QuoteId = id, ClientId = q.Quote!.ClientId, Type = req.Type, OccurredAt = req.OccurredAt ?? DateTime.UtcNow,
            TireCount = req.TireCount, Location = req.Location.Clean(), CounterpartName = req.CounterpartName.Clean(),
            CounterpartId = req.CounterpartId.Clean(), Notes = req.Notes.Clean(), AppointmentId = appointment?.Id,
            RegisteredById = User.GetUserId(),
        };
        db.TireMovements.Add(m);
        if (appointment is not null)
        {
            // Registering the hand-over is what completes a pickup/delivery appointment.
            appointment.Status = AppointmentStatus.Done;
            appointment.DoneAt = DateTime.UtcNow;
            appointment.QuoteId ??= id;
        }
        StartJob(q.Quote);
        db.LogQuoteActivity(q.Quote, User.GetUserId(), $"{MovementLabels[req.Type]}: {req.TireCount} neumático{(req.TireCount == 1 ? "" : "s")}",
            string.Join(" · ", new[] { req.CounterpartName.Clean() is { } n ? $"Con {n}" : null, req.Notes.Clean() }.Where(s => s is not null)),
            ActivityType.Visit);
        await db.SaveChangesAsync();

        if (SalesQueries.Outbound.Contains(req.Type)) await BatchesController.TryCompleteAsync(db, q.Quote, User.GetUserId());

        var saved = await db.TireMovements.AsNoTracking().WithDetails().FirstAsync(x => x.Id == m.Id);
        return saved.ToDto(signer);
    }

    [HttpDelete("movements/{id:guid}")]
    [HasPermission(Permissions.FieldWork)]
    public async Task<IActionResult> DeleteMovement(Guid id)
    {
        var m = await db.TireMovements.Include(x => x.Photos).FirstOrDefaultAsync(x => x.Id == id);
        if (m is null) return NotFound();
        if ((await OpenQuote(m.QuoteId)).Error is { } err) return err;
        foreach (var p in m.Photos) { storage.Delete(p); db.Files.Remove(p); }
        db.TireMovements.Remove(m);
        await db.SaveChangesAsync();
        return NoContent();
    }

    [HttpPost("movements/{id:guid}/photos")]
    [HasPermission(Permissions.FieldWork)]
    [RequestSizeLimit(FileStorage.MaxBytes + 1024 * 1024)]
    public async Task<ActionResult<PhotoDto>> AddMovementPhoto(Guid id, IFormFile file)
    {
        var m = await db.TireMovements.FirstOrDefaultAsync(x => x.Id == id);
        if (m is null) return NotFound();
        if ((await OpenQuote(m.QuoteId)).Error is { } err) return err;
        return await SavePhoto(file, f => f.MovementId = id);
    }

    [HttpDelete("photos/{id:guid}")]
    [HasPermission(Permissions.FieldWork)]
    public async Task<IActionResult> DeletePhoto(Guid id)
    {
        var f = await db.Files.FirstOrDefaultAsync(x => x.Id == id && x.Kind == FileKind.Photo);
        if (f is null) return NotFound();
        storage.Delete(f);
        db.Files.Remove(f);
        await db.SaveChangesAsync();
        return NoContent();
    }

    // ---------- Files (signed links) ----------

    /// <summary>Serves a stored file to anyone holding a valid, unexpired signed link (see FileUrlSigner).</summary>
    [HttpGet("files/{id:guid}")]
    [AllowAnonymous]
    public async Task<IActionResult> Download(Guid id, long exp, string? sig)
    {
        if (!signer.Verify(id, exp, sig)) return NotFound();
        var f = await db.Files.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id);
        if (f is null || !System.IO.File.Exists(storage.FullPath(f))) return NotFound();
        Response.Headers.CacheControl = "private, max-age=3600";
        return PhysicalFile(storage.FullPath(f), f.ContentType, f.Kind == FileKind.Invoice ? f.FileName : null);
    }

    // ---------- helpers ----------

    private async Task<(Quote? Quote, ActionResult? Error)> OpenQuote(Guid id)
    {
        var q = await db.Quotes.VisibleTo(User).FirstOrDefaultAsync(x => x.Id == id);
        if (q is null) return (null, NotFound());
        if (!q.Status.AcceptsWork())
            return (q, Problem(statusCode: 409, title: q.Status == QuoteStatus.Completed
                ? "El trabajo ya está cerrado con factura. Para corregirlo, quita la factura en el ERP."
                : "La cotización debe estar aprobada para registrar trabajo."));
        return (q, null);
    }

    private void StartJob(Quote q)
    {
        if (q.Status != QuoteStatus.Approved) return;
        q.Status = QuoteStatus.InProgress;
        db.LogQuoteActivity(q, User.GetUserId(), "Aprobada → En curso", "Se registró el primer trabajo en terreno.");
    }

    private async Task<ActionResult?> ApplyWheel(WheelRecord w, SaveWheelRequest r, Guid clientId)
    {
        Vehicle? vehicle = null;
        if (r.VehicleId is { } vid)
        {
            vehicle = await db.Vehicles.FirstOrDefaultAsync(v => v.Id == vid && v.ClientId == clientId);
            if (vehicle is null) return Problem(statusCode: 400, title: "El vehículo no pertenece a este cliente.");
        }
        else if (r.Plate.Clean() is { } typed)
        {
            // Typing a new plate in the field registers the vehicle on the client automatically.
            var plate = QuoteMath.NormalizePlate(typed);
            if (plate.Length < 4) return Problem(statusCode: 400, title: "La patente no es válida.");
            vehicle = await db.Vehicles.FirstOrDefaultAsync(v => v.ClientId == clientId && v.Plate == plate)
                ?? db.Vehicles.Add(new Vehicle { ClientId = clientId, Plate = plate }).Entity;
        }
        if (r.ProductId is { } pid && !await db.Products.AnyAsync(p => p.Id == pid))
            return Problem(statusCode: 400, title: "El producto no existe.");

        w.Vehicle = vehicle;
        w.VehicleId = vehicle?.Id;
        w.Plate = vehicle?.Plate;
        w.Position = r.Position.Clean();
        w.TireBrand = r.TireBrand.Clean();
        w.TireSize = r.TireSize.Clean()?.ToUpperInvariant();
        w.Serial = r.Serial.Clean()?.ToUpperInvariant();
        w.ProductId = r.ProductId;
        w.ProductQuantity = r.ProductQuantity;
        w.Notes = r.Notes.Clean();
        if (r.WorkedAt is not null) w.WorkedAt = r.WorkedAt.Value;
        return null;
    }

    private async Task<WheelRecordDto> WheelDto(Guid id) =>
        (await db.WheelRecords.AsNoTracking().WithDetails().FirstAsync(x => x.Id == id)).ToDto(signer);

    private async Task<ActionResult<PhotoDto>> SavePhoto(IFormFile file, Action<StoredFile> link)
    {
        if (FileStorage.Validate(file, FileKind.Photo) is { } error)
            return ValidationProblem(new ValidationProblemDetails(new Dictionary<string, string[]> { ["file"] = [error] }));
        var stored = await storage.SaveAsync(file, FileKind.Photo, User.GetUserId());
        link(stored);
        db.Files.Add(stored);
        await db.SaveChangesAsync();
        return stored.ToDto(signer);
    }
}
