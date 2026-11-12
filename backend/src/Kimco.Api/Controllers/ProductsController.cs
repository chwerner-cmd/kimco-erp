using Kimco.Api.Auth;
using Kimco.Api.Contracts;
using Kimco.Domain.Sales;
using Kimco.Domain.Users;
using Kimco.Infrastructure.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Kimco.Api.Controllers;

[ApiController]
[Route("api/products")]
public class ProductsController(KimcoDbContext db) : ControllerBase
{
    /// <summary>Catalog for quote lines and the field app. Any signed-in user can read it.</summary>
    [HttpGet]
    [Authorize]
    public async Task<List<ProductDto>> List(string? q, bool? active)
    {
        var query = db.Products.AsNoTracking();
        if (active is not null) query = query.Where(p => p.IsActive == active);
        if (!string.IsNullOrWhiteSpace(q))
        {
            var t = q.Trim().ToLower();
            query = query.Where(p => p.Name.ToLower().Contains(t) || p.Code.ToLower().Contains(t));
        }
        return (await query.OrderBy(p => p.Name).ToListAsync()).Select(p => p.ToDto()).ToList();
    }

    [HttpPost]
    [HasPermission(Permissions.ProductsManage)]
    public async Task<ActionResult<ProductDto>> Create(SaveProductRequest req)
    {
        if (await CodeTaken(req.Code, null) is { } dup) return dup;
        var p = new Product();
        Apply(p, req);
        db.Products.Add(p);
        await db.SaveChangesAsync();
        return p.ToDto();
    }

    [HttpPut("{id:guid}")]
    [HasPermission(Permissions.ProductsManage)]
    public async Task<IActionResult> Update(Guid id, SaveProductRequest req)
    {
        var p = await db.Products.FindAsync(id);
        if (p is null) return NotFound();
        if (await CodeTaken(req.Code, id) is { } dup) return dup;
        // Existing quote lines keep their own description/price; changing the catalog only affects new quotes.
        Apply(p, req);
        await db.SaveChangesAsync();
        return NoContent();
    }

    private async Task<ActionResult?> CodeTaken(string code, Guid? exceptId)
    {
        var c = code.Trim().ToUpperInvariant();
        if (!await db.Products.AnyAsync(p => p.Code == c && p.Id != exceptId)) return null;
        return ValidationProblem(new ValidationProblemDetails(new Dictionary<string, string[]>
        {
            ["code"] = ["Ya existe un producto con este código."],
        }));
    }

    private static void Apply(Product p, SaveProductRequest r)
    {
        p.Code = r.Code.Trim().ToUpperInvariant();
        p.Name = r.Name.Trim();
        p.Description = r.Description.Clean();
        p.Unit = r.Unit;
        p.UnitPrice = Math.Round(r.UnitPrice, 0);
        p.CountsWheels = r.CountsWheels;
        p.WheelsPerUnit = r.CountsWheels ? Math.Max(1, r.WheelsPerUnit) : 1;
        p.IsActive = r.IsActive;
    }
}

[ApiController]
[Route("api/clients/{clientId:guid}/vehicles")]
[Authorize]
public class VehiclesController(KimcoDbContext db) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<List<VehicleDto>>> List(Guid clientId)
    {
        if (!User.HasPermission(Permissions.ClientsView) && !User.CanSeeWork()) return Forbid();
        if (!await db.Clients.VisibleTo(User).AnyAsync(c => c.Id == clientId) && !User.HasPermission(Permissions.FieldWork))
            return NotFound();
        var rows = await db.Vehicles.AsNoTracking().Where(v => v.ClientId == clientId).OrderBy(v => v.Plate)
            .Select(v => new { V = v, Done = db.WheelRecords.Count(w => w.VehicleId == v.Id) }).ToListAsync();
        return rows.Select(r => r.V.ToDto(r.Done)).ToList();
    }

    [HttpPost]
    public async Task<ActionResult<VehicleDto>> Create(Guid clientId, SaveVehicleRequest req)
    {
        if (!CanEdit()) return Forbid();
        if (!await db.Clients.AnyAsync(c => c.Id == clientId)) return NotFound();
        var plate = QuoteMath.NormalizePlate(req.Plate);
        if (plate.Length < 4) return PlateInvalid();
        if (await db.Vehicles.AnyAsync(v => v.ClientId == clientId && v.Plate == plate)) return PlateTaken();

        var v = new Vehicle { ClientId = clientId };
        Apply(v, req, plate);
        db.Vehicles.Add(v);
        await db.SaveChangesAsync();
        return v.ToDto(0);
    }

    [HttpPut("{id:guid}")]
    public async Task<IActionResult> Update(Guid clientId, Guid id, SaveVehicleRequest req)
    {
        if (!CanEdit()) return Forbid();
        var v = await db.Vehicles.FirstOrDefaultAsync(x => x.Id == id && x.ClientId == clientId);
        if (v is null) return NotFound();
        var plate = QuoteMath.NormalizePlate(req.Plate);
        if (plate.Length < 4) return PlateInvalid();
        if (await db.Vehicles.AnyAsync(x => x.ClientId == clientId && x.Plate == plate && x.Id != id)) return PlateTaken();
        Apply(v, req, plate);
        await db.SaveChangesAsync();
        return NoContent();
    }

    private bool CanEdit() => User.HasPermission(Permissions.ClientsManage) || User.HasPermission(Permissions.FieldWork);

    private ActionResult PlateInvalid() => ValidationProblem(new ValidationProblemDetails(
        new Dictionary<string, string[]> { ["plate"] = ["La patente no es válida."] }));

    private ActionResult PlateTaken() => ValidationProblem(new ValidationProblemDetails(
        new Dictionary<string, string[]> { ["plate"] = ["Este cliente ya tiene un vehículo con esa patente."] }));

    private static void Apply(Vehicle v, SaveVehicleRequest r, string plate)
    {
        v.Plate = plate;
        v.Type = r.Type;
        v.Brand = r.Brand.Clean();
        v.Model = r.Model.Clean();
        v.Year = r.Year;
        v.WheelCount = r.WheelCount;
        v.Notes = r.Notes.Clean();
    }
}
