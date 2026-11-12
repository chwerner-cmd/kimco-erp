using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using Kimco.Domain.Users;
using Microsoft.AspNetCore.Authorization;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;

namespace Kimco.Api.Auth;

public class JwtOptions
{
    public string Issuer { get; set; } = "kimco-erp";
    public string Audience { get; set; } = "kimco-erp";
    public string Key { get; set; } = "";
    public int ExpirationHours { get; set; } = 8;
}

public static class KimcoClaims
{
    public const string Permission = "perm";
}

public class TokenService(IOptions<JwtOptions> options)
{
    private readonly JwtOptions _opt = options.Value;

    public (string Token, DateTime ExpiresAt) Create(User user, IEnumerable<string> permissions)
    {
        var expires = DateTime.UtcNow.AddHours(_opt.ExpirationHours);
        var claims = new List<Claim>
        {
            new(JwtRegisteredClaimNames.Sub, user.Id.ToString()),
            new(JwtRegisteredClaimNames.Email, user.Email),
            new(JwtRegisteredClaimNames.Name, user.FullName),
            new(ClaimTypes.Role, user.Role.Name),
        };
        claims.AddRange(permissions.Select(p => new Claim(KimcoClaims.Permission, p)));

        var creds = new SigningCredentials(new SymmetricSecurityKey(Encoding.UTF8.GetBytes(_opt.Key)), SecurityAlgorithms.HmacSha256);
        var token = new JwtSecurityToken(_opt.Issuer, _opt.Audience, claims, expires: expires, signingCredentials: creds);
        return (new JwtSecurityTokenHandler().WriteToken(token), expires);
    }
}

/// <summary>[HasPermission(Permissions.UsersManage)] — requires the permission claim in the caller's token.</summary>
public sealed class HasPermissionAttribute(string permission) : AuthorizeAttribute(PolicyPrefix + permission)
{
    public const string PolicyPrefix = "perm:";
}

/// <summary>Builds "perm:xxx" policies on demand, so no policy has to be registered per permission.</summary>
public class PermissionPolicyProvider(IOptions<AuthorizationOptions> options) : DefaultAuthorizationPolicyProvider(options)
{
    public override async Task<AuthorizationPolicy?> GetPolicyAsync(string policyName)
    {
        if (!policyName.StartsWith(HasPermissionAttribute.PolicyPrefix))
            return await base.GetPolicyAsync(policyName);

        var permission = policyName[HasPermissionAttribute.PolicyPrefix.Length..];
        return new AuthorizationPolicyBuilder().RequireAuthenticatedUser().RequireClaim(KimcoClaims.Permission, permission).Build();
    }
}

public static class ClaimsPrincipalExtensions
{
    public static Guid GetUserId(this ClaimsPrincipal user) =>
        Guid.Parse(user.FindFirstValue(JwtRegisteredClaimNames.Sub) ?? user.FindFirstValue(ClaimTypes.NameIdentifier)!);

    public static bool HasPermission(this ClaimsPrincipal user, string permission) =>
        user.HasClaim(KimcoClaims.Permission, permission);
}
