using System.Net.Mail;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Kimco.Api.Contracts;
using Kimco.Api.Integrations;
using Kimco.Domain.Crm;
using Kimco.Infrastructure.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Cors;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Kimco.Api.Controllers;

/// <summary>
/// Endpoint the Kimco website's contact form posts to. Accepts:
///  - JSON (fetch/AJAX) with the site key in the X-Api-Key header, answering JSON;
///  - a classic HTML form post (application/x-www-form-urlencoded) with the key in the "_key" field,
///    answering with a redirect to the thank-you page.
/// Browser calls must come from one of WebLeads:AllowedOrigins.
/// </summary>
[ApiController]
[Route("api/public/leads")]
[AllowAnonymous]
[EnableCors(WebLeadsOptions.CorsPolicy)]
[EnableRateLimiting("public")]
public class PublicLeadsController(KimcoDbContext db, IOptions<WebLeadsOptions> options, ILogger<PublicLeadsController> log)
    : ControllerBase
{
    private readonly WebLeadsOptions _opt = options.Value;

    /// <summary>
    /// One action for both formats (two actions on the same route would make CORS preflights ambiguous).
    /// The body is read by hand so neither format gets an automatic, English-only 400.
    /// </summary>
    [HttpPost]
    public async Task<IActionResult> Post([FromHeader(Name = "X-Api-Key")] string? apiKey)
    {
        if (Request.HasFormContentType)
        {
            var form = await Request.ReadFormAsync();
            if (Reject(form["_key"]) is { } rejectedForm) return rejectedForm;

            var fromForm = new WebLeadRequest
            {
                Name = form["name"], Email = form["email"], Phone = form["phone"], Company = form["company"],
                Subject = form["subject"], Message = form["message"], Page = form["page"],
                UtmSource = form["utmSource"], UtmMedium = form["utmMedium"], UtmCampaign = form["utmCampaign"],
                Website = form["website"],
            };
            var formErrors = Validate(fromForm);
            if (formErrors.Count > 0) return FormResult(ok: false, formErrors.Values.First()[0]);

            await SaveAsync(fromForm);
            return FormResult(ok: true, null);
        }

        if (Reject(apiKey) is { } rejected) return rejected;

        WebLeadRequest? req;
        try
        {
            req = await JsonSerializer.DeserializeAsync<WebLeadRequest>(Request.Body, JsonOptions);
        }
        catch (JsonException)
        {
            req = null;
        }
        if (req is null) return Problem(statusCode: 400, title: "El contenido enviado no es un JSON válido.");

        var errors = Validate(req);
        if (errors.Count > 0) return ValidationProblem(new ValidationProblemDetails(errors));

        await SaveAsync(req);
        return Accepted(new { ok = true, message = "¡Gracias! Recibimos tu mensaje y te contactaremos pronto." });
    }

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private IActionResult? Reject(string? apiKey)
    {
        if (string.IsNullOrEmpty(_opt.ApiKey) || string.IsNullOrEmpty(apiKey)
            || !CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(apiKey), Encoding.UTF8.GetBytes(_opt.ApiKey)))
            return Unauthorized();

        // Browsers always send Origin on cross-site posts; only listed websites may use the form key.
        // The CRM's own origin is always allowed (its "Enviar prueba" button posts from there).
        var origin = Request.Headers.Origin.ToString().TrimEnd('/');
        var self = $"{Request.Scheme}://{Request.Host}";
        if (_opt.AllowedOrigins.Length > 0 && !string.IsNullOrEmpty(origin)
            && !origin.Equals(self, StringComparison.OrdinalIgnoreCase)
            && !_opt.AllowedOrigins.Contains(origin, StringComparer.OrdinalIgnoreCase))
        {
            log.LogWarning("Web lead rejected from origin {Origin}", origin);
            return Problem(statusCode: 403,
                title: $"Origen no autorizado: {origin}. Agrégalo en WebLeads:AllowedOrigins del servidor.");
        }
        return null;
    }

    private static Dictionary<string, string[]> Validate(WebLeadRequest r)
    {
        var e = new Dictionary<string, string[]>();
        if (string.IsNullOrWhiteSpace(r.Name)) e["name"] = ["Ingresa tu nombre."];
        else if (r.Name.Length > 120) e["name"] = ["El nombre es demasiado largo."];
        if (string.IsNullOrWhiteSpace(r.Email) && string.IsNullOrWhiteSpace(r.Phone))
            e["email"] = ["Indica un correo o un teléfono de contacto."];
        if (!string.IsNullOrWhiteSpace(r.Email) && !MailAddress.TryCreate(r.Email.Trim(), out _))
            e["email"] = ["El correo no es válido."];
        if (r.Message?.Length > 4000) e["message"] = ["El mensaje es demasiado largo (máx. 4000 caracteres)."];
        return e;
    }

    private async Task SaveAsync(WebLeadRequest r)
    {
        // Honeypot filled → bot. Pretend it worked so it doesn't retry.
        if (!string.IsNullOrWhiteSpace(r.Website))
        {
            log.LogInformation("Discarded web lead caught by honeypot");
            return;
        }

        var email = Cut(r.Email.Clean()?.ToLowerInvariant(), 160);
        var subject = Cut(r.Subject.Clean(), 200);
        var message = Cut(r.Message.Clean(), 4000);
        var detail = Cut(string.Join(" · ", new[]
        {
            r.Page.Clean(),
            r.UtmSource.Clean() is { } s ? $"utm: {s}" : null,
            r.UtmMedium.Clean(),
            r.UtmCampaign.Clean(),
        }.Where(x => x is not null)), 200);

        // Same person writing again while their lead is still open → add to that lead's history
        // instead of creating a duplicate the team would have to merge by hand.
        var open = email is null ? null : await db.Leads
            .Where(l => l.Email == email && (l.Status == LeadStatus.New || l.Status == LeadStatus.Contacted || l.Status == LeadStatus.Qualified))
            .OrderByDescending(l => l.CreatedAt)
            .FirstOrDefaultAsync();

        if (open is not null)
        {
            db.Activities.Add(new Activity
            {
                LeadId = open.Id, Type = ActivityType.Email, AuthorId = null,
                Subject = subject is null ? "Nuevo mensaje desde la web" : $"Nuevo mensaje desde la web: {subject}",
                Body = message ?? "",
            });
            open.Phone ??= Cut(r.Phone.Clean(), 40);
            open.Company ??= Cut(r.Company.Clean(), 160);
            open.UpdatedAt = DateTime.UtcNow;
        }
        else
        {
            db.Leads.Add(new Lead
            {
                FullName = Cut(r.Name!.Trim(), 120)!,
                Email = email,
                Phone = Cut(r.Phone.Clean(), 40),
                Company = Cut(r.Company.Clean(), 160),
                Subject = subject,
                Message = message,
                Source = LeadSource.Web,
                SourceDetail = detail == "" ? null : detail,
            });
        }
        await db.SaveChangesAsync();
    }

    /// <summary>Plain HTML form response: redirect back to the website, or a minimal page if none is configured.</summary>
    private IActionResult FormResult(bool ok, string? error)
    {
        if (ok && IsAllowedRedirect(_opt.ThankYouUrl)) return Redirect(_opt.ThankYouUrl!);

        var title = ok ? "¡Gracias por escribirnos!" : "No pudimos enviar tu mensaje";
        var text = ok ? "Recibimos tu mensaje. Un ejecutivo de Kimco te contactará pronto." : System.Net.WebUtility.HtmlEncode(error);
        var html = $"""
            <!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
            <title>Kimco</title></head>
            <body style="font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#f5f7fb;color:#0f172a">
            <div style="max-width:420px;padding:32px;text-align:center;background:#fff;border-radius:14px;box-shadow:0 4px 20px rgba(0,0,0,.08)">
            <h1 style="font-size:22px">{title}</h1><p style="color:#475569">{text}</p>
            <a href="javascript:history.back()" style="color:#2554e0">Volver</a></div></body></html>
            """;
        return new ContentResult { Content = html, ContentType = "text/html; charset=utf-8", StatusCode = ok ? 200 : 400 };
    }

    /// <summary>Only redirect to the configured websites, never to an arbitrary URL.</summary>
    private bool IsAllowedRedirect(string? url) =>
        Uri.TryCreate(url, UriKind.Absolute, out var u)
        && _opt.AllowedOrigins.Contains(u.GetLeftPart(UriPartial.Authority), StringComparer.OrdinalIgnoreCase);

    private static string? Cut(string? s, int max) => s is null ? null : s.Length <= max ? s : s[..max];
}
