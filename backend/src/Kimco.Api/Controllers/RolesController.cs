using Kimco.Api.Auth;
using Kimco.Api.Contracts;
using Kimco.Domain.Users;
using Kimco.Infrastructure.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Kimco.Api.Controllers;

[ApiController]
[Route("api/roles")]
public class RolesController(KimcoDbContext db) : ControllerBase
{
    [HttpGet("permissions")]
    [Authorize]
    public IReadOnlyList<Permissions.PermissionGroup> Catalog() => Permissions.Groups;

    [HttpGet]
    [Authorize]
    public async Task<List<RoleDto>> List()
    {
        var roles = await db.Roles.AsNoTracking().Include(r => r.Permissions)
            .Select(r => new { Role = r, UserCount = r.Users.Count }).ToListAsync();
        return roles.OrderByDescending(x => x.Role.IsSystem).ThenBy(x => x.Role.Name)
            .Select(x => ToDto(x.Role, x.UserCount)).ToList();
    }

    [HttpGet("{id:guid}")]
    [HasPermission(Permissions.RolesManage)]
    public async Task<ActionResult<RoleDto>> Get(Guid id)
    {
        var role = await db.Roles.AsNoTracking().Include(r => r.Permissions).FirstOrDefaultAsync(r => r.Id == id);
        if (role is null) return NotFound();
        return ToDto(role, await db.Users.CountAsync(u => u.RoleId == id));
    }

    [HttpPost]
    [HasPermission(Permissions.RolesManage)]
    public async Task<ActionResult<RoleDto>> Create(SaveRoleRequest req)
    {
        if (Validate(req) is { } invalid) return invalid;
        if (await db.Roles.AnyAsync(r => r.Name == req.Name.Trim())) return NameTaken();

        var role = new Role
        {
            Name = req.Name.Trim(),
            Description = req.Description,
            Permissions = req.Permissions.Distinct().Select(p => new RolePermission { Permission = p }).ToList(),
        };
        db.Roles.Add(role);
        await db.SaveChangesAsync();
        return CreatedAtAction(nameof(Get), new { id = role.Id }, ToDto(role, 0));
    }

    [HttpPut("{id:guid}")]
    [HasPermission(Permissions.RolesManage)]
    public async Task<IActionResult> Update(Guid id, SaveRoleRequest req)
    {
        var role = await db.Roles.Include(r => r.Permissions).FirstOrDefaultAsync(r => r.Id == id);
        if (role is null) return NotFound();
        if (Validate(req) is { } invalid) return invalid;
        if (await db.Roles.AnyAsync(r => r.Name == req.Name.Trim() && r.Id != id)) return NameTaken();

        role.Description = req.Description;
        if (!role.IsSystem)
        {
            // The system role keeps its name and the full permission set.
            role.Name = req.Name.Trim();
            role.Permissions.Clear();
            role.Permissions.AddRange(req.Permissions.Distinct().Select(p => new RolePermission { Permission = p }));
        }
        await db.SaveChangesAsync();
        return NoContent();
    }

    [HttpDelete("{id:guid}")]
    [HasPermission(Permissions.RolesManage)]
    public async Task<IActionResult> Delete(Guid id)
    {
        var role = await db.Roles.FirstOrDefaultAsync(r => r.Id == id);
        if (role is null) return NotFound();
        if (role.IsSystem) return Problem(statusCode: 409, title: "El rol de sistema no se puede eliminar.");
        if (await db.Users.AnyAsync(u => u.RoleId == id))
            return Problem(statusCode: 409, title: "Hay usuarios con este rol. Reasígnalos antes de eliminarlo.");

        db.Roles.Remove(role);
        await db.SaveChangesAsync();
        return NoContent();
    }

    private ActionResult? Validate(SaveRoleRequest req)
    {
        var unknown = req.Permissions.Where(p => !Permissions.IsValid(p)).ToList();
        if (unknown.Count == 0) return null;
        return ValidationProblem(new ValidationProblemDetails(new Dictionary<string, string[]>
        {
            ["permissions"] = [$"Permisos desconocidos: {string.Join(", ", unknown)}"],
        }));
    }

    private ActionResult NameTaken() => ValidationProblem(new ValidationProblemDetails(
        new Dictionary<string, string[]> { ["name"] = ["Ya existe un rol con este nombre."] }));

    private static RoleDto ToDto(Role r, int userCount) => new(r.Id, r.Name, r.Description, r.IsSystem, userCount,
        r.IsSystem ? Permissions.All.ToList() : r.Permissions.Select(p => p.Permission).ToList());
}
