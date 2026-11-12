using Kimco.Api.Auth;
using Kimco.Api.Integrations;
using Kimco.Domain.Crm;
using Kimco.Domain.Users;
using Kimco.Infrastructure.Data;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Kimco.Api.Controllers;

[ApiController]
[Route("api/integrations")]
public class IntegrationsController(KimcoDbContext db, IOptions<WebLeadsOptions> options) : ControllerBase
{
    public record WebFormInfo(string Endpoint, bool Configured, string ApiKey, IReadOnlyList<string> AllowedOrigins,
        string? ThankYouUrl, int LeadsLast30Days, DateTime? LastLeadAt);

    /// <summary>Everything the web developer needs to connect the site's contact form, plus a health indicator.</summary>
    [HttpGet("web-form")]
    [HasPermission(Permissions.IntegrationsManage)]
    public async Task<WebFormInfo> WebForm()
    {
        var o = options.Value;
        var baseUrl = (o.PublicApiUrl ?? $"{Request.Scheme}://{Request.Host}").TrimEnd('/');
        var since = DateTime.UtcNow.AddDays(-30);
        var web = db.Leads.AsNoTracking().Where(l => l.Source == LeadSource.Web);

        return new WebFormInfo(
            $"{baseUrl}/api/public/leads",
            Configured: !string.IsNullOrEmpty(o.ApiKey),
            o.ApiKey,
            o.AllowedOrigins,
            o.ThankYouUrl,
            await web.CountAsync(l => l.CreatedAt >= since),
            await web.OrderByDescending(l => l.CreatedAt).Select(l => (DateTime?)l.CreatedAt).FirstOrDefaultAsync());
    }
}
