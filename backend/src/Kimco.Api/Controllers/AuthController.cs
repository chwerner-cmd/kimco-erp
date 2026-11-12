using Kimco.Api.Auth;
using Kimco.Api.Contracts;
using Kimco.Domain.Users;
using Kimco.Infrastructure.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;

namespace Kimco.Api.Controllers;

[ApiController]
[Route("api/auth")]
public class AuthController(KimcoDbContext db, TokenService tokens, IPasswordHasher<User> hasher) : ControllerBase
{
    [HttpPost("login")]
    [AllowAnonymous]
    [EnableRateLimiting("auth")]
    public async Task<ActionResult<LoginResponse>> Login(LoginRequest req)
    {
        var user = await db.Users.Include(u => u.Role).ThenInclude(r => r.Permissions)
            .FirstOrDefaultAsync(u => u.Email == req.Email.Trim().ToLower());

        // Same message for unknown email and wrong password so accounts can't be enumerated.
        if (user is null || hasher.VerifyHashedPassword(user, user.PasswordHash, req.Password) == PasswordVerificationResult.Failed)
            return Problem(statusCode: 401, title: "Correo o contraseña incorrectos.");
        if (!user.IsActive)
            return Problem(statusCode: 403, title: "Tu usuario está desactivado. Contacta a un administrador.");

        user.LastLoginAt = DateTime.UtcNow;
        await db.SaveChangesAsync();

        var perms = PermissionsOf(user.Role);
        var (token, expires) = tokens.Create(user, perms);
        return new LoginResponse(token, expires, ToDto(user, perms));
    }

    [HttpGet("me")]
    [Authorize]
    public async Task<ActionResult<AuthUserDto>> Me()
    {
        var user = await db.Users.Include(u => u.Role).ThenInclude(r => r.Permissions)
            .FirstOrDefaultAsync(u => u.Id == User.GetUserId());
        if (user is null || !user.IsActive) return Unauthorized();
        return ToDto(user, PermissionsOf(user.Role));
    }

    [HttpPost("change-password")]
    [Authorize]
    public async Task<IActionResult> ChangePassword(ChangePasswordRequest req)
    {
        var user = await db.Users.FindAsync(User.GetUserId());
        if (user is null) return Unauthorized();
        if (hasher.VerifyHashedPassword(user, user.PasswordHash, req.CurrentPassword) == PasswordVerificationResult.Failed)
            return ValidationProblem(new ValidationProblemDetails(new Dictionary<string, string[]>
            {
                ["currentPassword"] = ["La contraseña actual no es correcta."],
            }));

        user.PasswordHash = hasher.HashPassword(user, req.NewPassword);
        await db.SaveChangesAsync();
        return NoContent();
    }

    private static List<string> PermissionsOf(Role role) =>
        role.IsSystem ? Permissions.All.ToList() : role.Permissions.Select(p => p.Permission).ToList();

    private static AuthUserDto ToDto(User u, List<string> perms) =>
        new(u.Id, u.FullName, u.Email, u.JobTitle, u.Role.Name, perms);
}
