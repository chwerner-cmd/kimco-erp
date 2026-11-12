using Kimco.Api.Auth;
using Kimco.Api.Contracts;
using Kimco.Domain.Users;
using Kimco.Infrastructure.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Kimco.Api.Controllers;

[ApiController]
[Route("api/users")]
public class UsersController(KimcoDbContext db, IPasswordHasher<User> hasher) : ControllerBase
{
    [HttpGet]
    [HasPermission(Permissions.UsersView)]
    public async Task<PagedResult<UserListItemDto>> List(string? q, Guid? roleId, bool? active, int page = 1, int pageSize = 25)
    {
        var query = db.Users.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(q))
        {
            var term = q.Trim().ToLower();
            query = query.Where(u => u.FullName.ToLower().Contains(term) || u.Email.Contains(term));
        }
        if (roleId is not null) query = query.Where(u => u.RoleId == roleId);
        if (active is not null) query = query.Where(u => u.IsActive == active);

        var total = await query.CountAsync();
        var items = await query.OrderBy(u => u.FullName)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(u => new UserListItemDto(u.Id, u.FullName, u.Email, u.JobTitle, u.Phone, u.RoleId, u.Role.Name,
                u.IsActive, u.LastLoginAt, u.CreatedAt))
            .ToListAsync();
        return new PagedResult<UserListItemDto>(items, total, page, pageSize);
    }

    /// <summary>Lightweight list of active users for "assign to" pickers. Any signed-in user can call it.</summary>
    [HttpGet("lookup")]
    [Authorize]
    public Task<List<UserLookupDto>> Lookup() =>
        db.Users.AsNoTracking().Where(u => u.IsActive).OrderBy(u => u.FullName)
            .Select(u => new UserLookupDto(u.Id, u.FullName)).ToListAsync();

    [HttpGet("{id:guid}")]
    [HasPermission(Permissions.UsersView)]
    public async Task<ActionResult<UserListItemDto>> Get(Guid id)
    {
        var u = await db.Users.AsNoTracking().Where(x => x.Id == id)
            .Select(u => new UserListItemDto(u.Id, u.FullName, u.Email, u.JobTitle, u.Phone, u.RoleId, u.Role.Name,
                u.IsActive, u.LastLoginAt, u.CreatedAt))
            .FirstOrDefaultAsync();
        return u is null ? NotFound() : u;
    }

    [HttpPost]
    [HasPermission(Permissions.UsersManage)]
    public async Task<ActionResult<UserListItemDto>> Create(CreateUserRequest req)
    {
        var email = req.Email.Trim().ToLowerInvariant();
        if (await db.Users.AnyAsync(u => u.Email == email)) return EmailTaken();
        if (!await db.Roles.AnyAsync(r => r.Id == req.RoleId)) return UnknownRole();

        var user = new User
        {
            FullName = req.FullName.Trim(), Email = email, Phone = req.Phone, JobTitle = req.JobTitle, RoleId = req.RoleId,
        };
        user.PasswordHash = hasher.HashPassword(user, req.Password);
        db.Users.Add(user);
        await db.SaveChangesAsync();
        return CreatedAtAction(nameof(Get), new { id = user.Id }, (await Get(user.Id)).Value);
    }

    [HttpPut("{id:guid}")]
    [HasPermission(Permissions.UsersManage)]
    public async Task<IActionResult> Update(Guid id, UpdateUserRequest req)
    {
        var user = await db.Users.Include(u => u.Role).FirstOrDefaultAsync(u => u.Id == id);
        if (user is null) return NotFound();

        var email = req.Email.Trim().ToLowerInvariant();
        if (await db.Users.AnyAsync(u => u.Email == email && u.Id != id)) return EmailTaken();
        if (!await db.Roles.AnyAsync(r => r.Id == req.RoleId)) return UnknownRole();

        // Never leave the platform without an active administrator.
        var losesAdmin = user.Role.IsSystem && user.IsActive && (!req.IsActive || req.RoleId != user.RoleId);
        if (losesAdmin && !await db.Users.AnyAsync(u => u.Id != id && u.IsActive && u.Role.IsSystem))
            return Problem(statusCode: 409, title: "Debe existir al menos un administrador activo.");
        if (id == User.GetUserId() && !req.IsActive)
            return Problem(statusCode: 409, title: "No puedes desactivar tu propio usuario.");

        user.FullName = req.FullName.Trim();
        user.Email = email;
        user.Phone = req.Phone;
        user.JobTitle = req.JobTitle;
        user.RoleId = req.RoleId;
        user.IsActive = req.IsActive;
        await db.SaveChangesAsync();
        return NoContent();
    }

    [HttpPost("{id:guid}/reset-password")]
    [HasPermission(Permissions.UsersManage)]
    public async Task<IActionResult> ResetPassword(Guid id, ResetPasswordRequest req)
    {
        var user = await db.Users.FindAsync(id);
        if (user is null) return NotFound();
        user.PasswordHash = hasher.HashPassword(user, req.NewPassword);
        await db.SaveChangesAsync();
        return NoContent();
    }

    private ActionResult EmailTaken() => ValidationProblem(new ValidationProblemDetails(
        new Dictionary<string, string[]> { ["email"] = ["Ya existe un usuario con este correo."] }));

    private ActionResult UnknownRole() => ValidationProblem(new ValidationProblemDetails(
        new Dictionary<string, string[]> { ["roleId"] = ["El rol seleccionado no existe."] }));
}
