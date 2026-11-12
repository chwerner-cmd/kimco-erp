using Kimco.Domain.Common;

namespace Kimco.Domain.Users;

public class Role : Entity
{
    public string Name { get; set; } = "";
    public string? Description { get; set; }

    /// <summary>System roles (e.g. Administrador) cannot be deleted and always keep every permission.</summary>
    public bool IsSystem { get; set; }

    public List<RolePermission> Permissions { get; set; } = [];
    public List<User> Users { get; set; } = [];
}

public class RolePermission
{
    public Guid RoleId { get; set; }
    public string Permission { get; set; } = "";
}
