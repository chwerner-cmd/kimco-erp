using Kimco.Domain.Common;

namespace Kimco.Domain.Users;

public class User : Entity
{
    public string FullName { get; set; } = "";
    public string Email { get; set; } = "";
    public string PasswordHash { get; set; } = "";
    public string? Phone { get; set; }
    public string? JobTitle { get; set; }
    public bool IsActive { get; set; } = true;
    public DateTime? LastLoginAt { get; set; }

    public Guid RoleId { get; set; }
    public Role Role { get; set; } = null!;
}
