using System.ComponentModel.DataAnnotations;

namespace Kimco.Api.Contracts;

public record PagedResult<T>(IReadOnlyList<T> Items, int Total, int Page, int PageSize);

public record LoginRequest([Required, EmailAddress] string Email, [Required] string Password);

public record AuthUserDto(Guid Id, string FullName, string Email, string? JobTitle, string Role, IReadOnlyList<string> Permissions);

public record LoginResponse(string Token, DateTime ExpiresAt, AuthUserDto User);

public record ChangePasswordRequest([Required] string CurrentPassword, [Required, MinLength(8)] string NewPassword);

public record UserListItemDto(Guid Id, string FullName, string Email, string? JobTitle, string? Phone,
    Guid RoleId, string RoleName, bool IsActive, DateTime? LastLoginAt, DateTime CreatedAt);

public record CreateUserRequest(
    [Required, MaxLength(120)] string FullName,
    [Required, EmailAddress, MaxLength(160)] string Email,
    [Required, MinLength(8)] string Password,
    [MaxLength(40)] string? Phone,
    [MaxLength(80)] string? JobTitle,
    [Required] Guid RoleId);

public record UpdateUserRequest(
    [Required, MaxLength(120)] string FullName,
    [Required, EmailAddress, MaxLength(160)] string Email,
    [MaxLength(40)] string? Phone,
    [MaxLength(80)] string? JobTitle,
    [Required] Guid RoleId,
    bool IsActive);

public record ResetPasswordRequest([Required, MinLength(8)] string NewPassword);

public record RoleDto(Guid Id, string Name, string? Description, bool IsSystem, int UserCount, IReadOnlyList<string> Permissions);

public record SaveRoleRequest(
    [Required, MaxLength(80)] string Name,
    [MaxLength(300)] string? Description,
    [Required] IReadOnlyList<string> Permissions);

public record UserLookupDto(Guid Id, string FullName);
