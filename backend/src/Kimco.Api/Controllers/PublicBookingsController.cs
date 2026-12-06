using System.Net.Mail;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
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
/// The website's online agenda (kimco.cl/agendar): free slots and time requests.
/// Same protection as the contact form: site key (X-Api-Key) + WebLeads:AllowedOrigins + rate limit.
/// Requests land as <see cref="BookingRequest"/> (Pending) plus a CRM lead; the team confirms them in the ERP.
/// </summary>
[ApiController]
[Route("api/public/bookings")]
[AllowAnonymous]
[EnableCors(WebLeadsOptions.CorsPolicy)]
public class PublicBookingsController(
    KimcoDbContext db,
    BookingAgenda agenda,
    IOptions<WebLeadsOptions> leadOptions,
    IOptions<WebBookingOptions> bookingOptions,
    ILogger<PublicBookingsController> log) : ControllerBase
{
    private readonly WebLeadsOptions _site = leadOptions.Value;
    private readonly WebBookingOptions _opt = bookingOptions.Value;
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public record SlotDto(string Start, string Label);
    public record DayDto(string Date, List<SlotDto> Slots);

    /// <summary>GET availability?service=taller&tires=4&from=2026-12-07&days=21</summary>
    [HttpGet("availability")]
    [EnableRateLimiting("public-read")]
    public async Task<IActionResult> Availability([FromHeader(Name = "X-Api-Key")] string? apiKey,
        string? service, int tires = 4, string? from = null, int days = 14)
    {
        if (Reject(apiKey) is { } rejected) return rejected;
        if (ParseService(service) is not { } svc) return Problem(statusCode: 400, title: "Servicio no válido.");
        tires = Math.Clamp(tires, 1, 2000);
        var start = DateOnly.TryParse(from, out var f) ? f : DateOnly.FromDateTime(DateTime.UtcNow);

        var free = await agenda.FreeSlotsAsync(svc, tires, start, days);
        var result = free.Select(d => new DayDto(
            d.Day.ToString("yyyy-MM-dd"),
            d.Slots.Select(s =>
            {
                var local = TimeZoneInfo.ConvertTimeFromUtc(s.StartUtc, agenda.Zone);
                return new SlotDto(s.StartUtc.ToString("yyyy-MM-ddTHH:mm:ssZ"), local.ToString("HH:mm"));
            }).ToList())).ToList();

        return Ok(new
        {
            online = agenda.CanBookOnline(svc, tires),
            durationMinutes = agenda.DurationFor(svc, tires),
            days = result,
        });
    }

    public class BookingRequestBody
    {
        public string? CustomerType { get; set; }
        public string? Service { get; set; }
        public string? VehicleType { get; set; }
        public int VehicleCount { get; set; } = 1;
        public int Tires { get; set; }
        public string? TireSize { get; set; }
        public string? Plate { get; set; }
        public DateTime? SlotStart { get; set; }
        public string? PreferredDate { get; set; }
        public string? PreferredWindow { get; set; }
        public string? Name { get; set; }
        public string? Email { get; set; }
        public string? Phone { get; set; }
        public string? Company { get; set; }
        public string? Rut { get; set; }
        public string? Commune { get; set; }
        public string? Notes { get; set; }
        public bool Consent { get; set; }
        public string? Website { get; set; }
        public string? Page { get; set; }
        public string? UtmSource { get; set; }
        public string? UtmMedium { get; set; }
        public string? UtmCampaign { get; set; }
    }

    [HttpPost]
    [EnableRateLimiting("public")]
    public async Task<IActionResult> Create([FromHeader(Name = "X-Api-Key")] string? apiKey)
    {
        if (Reject(apiKey) is { } rejected) return rejected;

        BookingRequestBody? r;
        try { r = await JsonSerializer.DeserializeAsync<BookingRequestBody>(Request.Body, Json); }
        catch (JsonException) { r = null; }
        if (r is null) return Problem(statusCode: 400, title: "El contenido enviado no es un JSON válido.");

        var errors = Validate(r, out var svc, out var preferred);
        if (errors.Count > 0) return ValidationProblem(new ValidationProblemDetails(errors));

        // Honeypot filled → bot. Answer as if it worked so it doesn't retry.
        if (!string.IsNullOrWhiteSpace(r.Website))
        {
            log.LogInformation("Discarded web booking caught by honeypot");
            return Accepted(new { ok = true, message = _opt.ThankYouMessage });
        }

        var tires = Math.Clamp(r.Tires, 1, 2000);
        DateTime? slot = null;
        if (r.SlotStart is { } s)
        {
            slot = s.Kind == DateTimeKind.Utc ? s : s.ToUniversalTime();
            if (!await agenda.IsFreeAsync(svc, tires, slot.Value))
                return Problem(statusCode: 409, title: "Esa hora acaba de ser tomada. Elige otra, por favor.");
        }

        var email = Cut(r.Email.Clean()?.ToLowerInvariant(), 160);
        var phone = Cut(r.Phone.Clean(), 40)!;
        var isCompany = string.Equals(r.CustomerType, "empresa", StringComparison.OrdinalIgnoreCase);
        var booking = new BookingRequest
        {
            Code = NewCode(),
            Service = svc,
            IsCompany = isCompany,
            VehicleType = Cut(r.VehicleType.Clean(), 40) ?? "otro",
            VehicleCount = Math.Clamp(r.VehicleCount, 1, 500),
            Tires = tires,
            TireSize = Cut(r.TireSize.Clean(), 60),
            Plate = Cut(r.Plate.Clean()?.ToUpperInvariant(), 20),
            RequestedStart = slot,
            PreferredDate = slot is null ? preferred : null,
            PreferredWindow = slot is null ? Cut(r.PreferredWindow.Clean(), 20) : null,
            DurationMinutes = agenda.DurationFor(svc, tires),
            FullName = Cut(r.Name!.Trim(), 120)!,
            Email = email,
            Phone = phone,
            Company = isCompany ? Cut(r.Company.Clean(), 160) : null,
            CompanyTaxId = isCompany ? Cut(r.Rut.Clean(), 20) : null,
            Commune = Cut(r.Commune.Clean(), 80),
            Notes = Cut(r.Notes.Clean(), 1000),
            SourceDetail = Cut(string.Join(" · ", new[] { r.Page.Clean(), r.UtmSource.Clean() is { } u ? $"utm: {u}" : null, r.UtmMedium.Clean(), r.UtmCampaign.Clean() }
                .Where(x => x is not null)), 200),
        };

        // Register it in the CRM pipeline too: reuse the person's open lead, or create one.
        var subject = $"Solicitud de hora {booking.Code}: {ServiceLabel(svc)}";
        var summary = Summary(booking);
        var open = email is null ? null : await db.Leads
            .Where(l => l.Email == email && (l.Status == LeadStatus.New || l.Status == LeadStatus.Contacted || l.Status == LeadStatus.Qualified))
            .OrderByDescending(l => l.CreatedAt).FirstOrDefaultAsync();
        if (open is not null)
        {
            db.Activities.Add(new Activity { LeadId = open.Id, Type = ActivityType.Note, AuthorId = null, Subject = subject, Body = summary });
            open.Phone ??= phone;
            open.Company ??= booking.Company;
            open.UpdatedAt = DateTime.UtcNow;
            booking.LeadId = open.Id;
        }
        else
        {
            var lead = new Lead
            {
                FullName = booking.FullName, Email = email, Phone = phone, Company = booking.Company,
                Subject = subject, Message = summary, Source = LeadSource.Web,
                SourceDetail = string.IsNullOrEmpty(booking.SourceDetail) ? "agendar" : booking.SourceDetail,
            };
            db.Leads.Add(lead);
            booking.LeadId = lead.Id;
        }

        db.BookingRequests.Add(booking);
        await db.SaveChangesAsync();
        log.LogInformation("Web booking {Code} received ({Service})", booking.Code, svc);
        return StatusCode(201, new { ok = true, code = booking.Code, message = $"{_opt.ThankYouMessage} Tu código es {booking.Code}." });
    }

    // ---------- helpers ----------

    private IActionResult? Reject(string? apiKey)
    {
        if (string.IsNullOrEmpty(_site.ApiKey) || string.IsNullOrEmpty(apiKey)
            || !CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(apiKey), Encoding.UTF8.GetBytes(_site.ApiKey)))
            return Unauthorized();
        var origin = Request.Headers.Origin.ToString().TrimEnd('/');
        var self = $"{Request.Scheme}://{Request.Host}";
        if (_site.AllowedOrigins.Length > 0 && !string.IsNullOrEmpty(origin)
            && !origin.Equals(self, StringComparison.OrdinalIgnoreCase)
            && !_site.AllowedOrigins.Contains(origin, StringComparer.OrdinalIgnoreCase))
        {
            log.LogWarning("Web booking rejected from origin {Origin}", origin);
            return Problem(statusCode: 403, title: $"Origen no autorizado: {origin}.");
        }
        return null;
    }

    private static BookingService? ParseService(string? s) => s?.Trim().ToLowerInvariant() switch
    {
        "taller" => BookingService.Workshop,
        "neumaticos" => BookingService.TireDropOff,
        "evaluacion" => BookingService.FleetEvaluation,
        _ => null,
    };

    public static string ServiceLabel(BookingService s) => s switch
    {
        BookingService.Workshop => "instalación con vehículo",
        BookingService.TireDropOff => "entrega de neumáticos",
        _ => "evaluación de flota",
    };

    private Dictionary<string, string[]> Validate(BookingRequestBody r, out BookingService svc, out DateOnly? preferred)
    {
        var e = new Dictionary<string, string[]>();
        svc = ParseService(r.Service) ?? BookingService.Workshop;
        preferred = null;
        if (ParseService(r.Service) is null) e["service"] = ["Elige un servicio."];
        if (string.IsNullOrWhiteSpace(r.Name)) e["name"] = ["Ingresa tu nombre."];
        else if (r.Name.Length > 120) e["name"] = ["El nombre es demasiado largo."];
        var digits = (r.Phone ?? "").Count(char.IsDigit);
        if (digits < 8 || r.Phone!.Length > 40) e["phone"] = ["Ingresa un teléfono válido."];
        if (!string.IsNullOrWhiteSpace(r.Email) && !MailAddress.TryCreate(r.Email.Trim(), out _)) e["email"] = ["El correo no es válido."];
        if (!r.Consent) e["consent"] = ["Debes aceptar el uso de tus datos para coordinar la atención."];
        if (string.Equals(r.CustomerType, "empresa", StringComparison.OrdinalIgnoreCase) && string.IsNullOrWhiteSpace(r.Company))
            e["company"] = ["Ingresa el nombre de la empresa."];
        if (r.Tires < 1) e["tires"] = ["Indica cuántos neumáticos quieres proteger."];
        if (r.Notes?.Length > 1000) e["notes"] = ["Los comentarios son demasiado largos."];
        if (r.SlotStart is null)
        {
            if (!DateOnly.TryParse(r.PreferredDate, out var d)) e["preferredDate"] = ["Elige una fecha preferida."];
            else if (d < DateOnly.FromDateTime(DateTime.UtcNow.AddDays(-1)) || d > DateOnly.FromDateTime(DateTime.UtcNow.AddDays(120)))
                e["preferredDate"] = ["La fecha preferida no es válida."];
            else preferred = d;
        }
        return e;
    }

    private string Summary(BookingRequest b)
    {
        var when = b.RequestedStart is { } s
            ? TimeZoneInfo.ConvertTimeFromUtc(s, agenda.Zone).ToString("dddd d 'de' MMMM, HH:mm", new System.Globalization.CultureInfo("es-CL"))
            : $"preferencia {b.PreferredDate:dd-MM-yyyy} ({b.PreferredWindow ?? "cualquiera"})";
        return string.Join("\n", new[]
        {
            $"Código: {b.Code}",
            $"Cliente: {(b.IsCompany ? $"Empresa {b.Company}{(b.CompanyTaxId is null ? "" : $" · RUT {b.CompanyTaxId}")}" : "Persona")}",
            $"Servicio: {ServiceLabel(b.Service)}",
            $"Vehículo: {b.VehicleType}{(b.IsCompany ? $" × {b.VehicleCount}" : "")} · {b.Tires} neumáticos{(b.TireSize is null ? "" : $" · medida {b.TireSize}")}{(b.Plate is null ? "" : $" · patente {b.Plate}")}",
            $"Cuándo: {when} · {b.DurationMinutes} min",
            b.Commune is null ? null : $"Comuna: {b.Commune}",
            b.Notes is null ? null : $"Comentarios: {b.Notes}",
        }.Where(x => x is not null));
    }

    private static string NewCode() => $"W-{DateTime.UtcNow:yyMMdd}-{RandomNumberGenerator.GetInt32(1000, 10000)}";

    private static string? Cut(string? s, int max) => s is null ? null : s.Length <= max ? s : s[..max];
}
