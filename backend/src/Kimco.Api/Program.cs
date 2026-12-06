using System.Text;
using System.Text.Json.Serialization;
using System.Threading.RateLimiting;
using Kimco.Api.Auth;
using Kimco.Api.Integrations;
using Kimco.Domain.Users;
using Kimco.Infrastructure.Data;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddDbContext<KimcoDbContext>(o =>
    o.UseSqlServer(
        builder.Configuration.GetConnectionString("Default") is { Length: > 0 } cs
            ? cs
            : throw new InvalidOperationException("Configure ConnectionStrings:Default (SQL Server)."),
        // Retries brief network/failover blips, common with a database on another AWS host (RDS/EC2).
        sql => sql.EnableRetryOnFailure()));

// ---------- Auth ----------
var jwt = builder.Configuration.GetSection("Jwt").Get<JwtOptions>() ?? new JwtOptions();
if (jwt.Key.Length < 32)
    throw new InvalidOperationException("Configure Jwt:Key (mínimo 32 caracteres) en appsettings o variables de entorno.");

builder.Services.Configure<JwtOptions>(builder.Configuration.GetSection("Jwt"));
builder.Services.AddSingleton<TokenService>();
builder.Services.AddScoped<IPasswordHasher<User>, PasswordHasher<User>>();
builder.Services.AddSingleton<IAuthorizationPolicyProvider, PermissionPolicyProvider>();
builder.Services.AddAuthorization();
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(o =>
{
    o.MapInboundClaims = false;
    o.TokenValidationParameters = new TokenValidationParameters
    {
        ValidIssuer = jwt.Issuer,
        ValidAudience = jwt.Audience,
        IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwt.Key)),
        NameClaimType = "name",
        RoleClaimType = System.Security.Claims.ClaimTypes.Role,
        ClockSkew = TimeSpan.FromMinutes(1),
    };
});

// ---------- Rate limiting: login brute force and the public web form ----------
builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    o.AddPolicy("auth", ctx => RateLimitPartition.GetFixedWindowLimiter(
        ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 10, Window = TimeSpan.FromMinutes(1) }));
    o.AddPolicy("public", ctx => RateLimitPartition.GetFixedWindowLimiter(
        ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 20, Window = TimeSpan.FromMinutes(10) }));
    // Website agenda: reading free slots is cheap but should not be scraped in a loop.
    o.AddPolicy("public-read", ctx => RateLimitPartition.GetFixedWindowLimiter(
        ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 60, Window = TimeSpan.FromMinutes(10) }));
});

// ---------- Website contact form ----------
builder.Services.Configure<WebLeadsOptions>(builder.Configuration.GetSection("WebLeads"));
builder.Services.Configure<WebBookingOptions>(builder.Configuration.GetSection("WebBookings"));
builder.Services.AddScoped<BookingAgenda>();
var webForm = builder.Configuration.GetSection("WebLeads").Get<WebLeadsOptions>() ?? new WebLeadsOptions();

builder.Services.AddCors(o =>
{
    // The back-office app.
    o.AddDefaultPolicy(p => p
        .WithOrigins(builder.Configuration.GetSection("Cors:Origins").Get<string[]>() ?? [])
        .AllowAnyHeader().AllowAnyMethod());
    // The public website: contact form (POST leads) and agenda (GET free slots, POST bookings).
    o.AddPolicy(WebLeadsOptions.CorsPolicy, p =>
    {
        if (webForm.AllowedOrigins.Length > 0) p.WithOrigins(webForm.AllowedOrigins);
        else p.AllowAnyOrigin();
        p.WithMethods("GET", "POST").WithHeaders("Content-Type", "X-Api-Key");
    });
});

// Behind a reverse proxy (Caddy/Nginx) the real client IP and scheme come in X-Forwarded-* headers.
// Needed for the per-IP rate limits and for HTTPS detection. Only enable when the app port is not public.
if (builder.Configuration.GetValue<bool>("ReverseProxy:Enabled"))
{
    builder.Services.Configure<ForwardedHeadersOptions>(o =>
    {
        o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
        o.KnownIPNetworks.Clear();
        o.KnownProxies.Clear();
    });
}

builder.Services.AddControllers()
    .AddJsonOptions(o => o.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter()));
builder.Services.AddProblemDetails();
builder.Services.AddHostedService<Kimco.Api.Infrastructure.DatabaseBackupService>();
builder.Services.AddSingleton<Kimco.Api.Infrastructure.FileStorage>();
builder.Services.AddSingleton<Kimco.Api.Infrastructure.FileUrlSigner>();
builder.Services.AddOpenApi();

var app = builder.Build();

// ---------- Database: apply migrations and seed base data ----------
using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<KimcoDbContext>();
    await db.Database.MigrateAsync();
    var hasher = scope.ServiceProvider.GetRequiredService<IPasswordHasher<User>>();
    var seed = app.Configuration.GetSection("Seed");
    await DbSeeder.SeedAsync(db,
        seed["AdminEmail"] ?? "admin@kimco.cl",
        seed["AdminPassword"] ?? throw new InvalidOperationException("Configure Seed:AdminPassword para crear el primer administrador."),
        pwd => hasher.HashPassword(null!, pwd),
        includeDemoData: seed.GetValue<bool>("DemoData"));
}

if (app.Configuration.GetValue<bool>("ReverseProxy:Enabled"))
    app.UseForwardedHeaders();

app.UseExceptionHandler();

// Security headers set here rather than in web.config, so they work on any IIS configuration.
app.Use(async (ctx, next) =>
{
    var h = ctx.Response.Headers;
    h["X-Content-Type-Options"] = "nosniff";
    h["Referrer-Policy"] = "strict-origin-when-cross-origin";
    h["X-Frame-Options"] = "DENY";
    await next();
});

// Outside development everything (CRM, API, website script) is HTTPS only. Must run before static files.
if (!app.Environment.IsDevelopment())
{
    app.UseHsts();
    app.UseHttpsRedirection();
}

// In production the compiled Angular app is served from wwwroot by this same server.
var serveSpa = File.Exists(Path.Combine(app.Environment.WebRootPath ?? "", "index.html"));
if (serveSpa)
{
    app.UseDefaultFiles();
    app.UseStaticFiles();
}
if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
    // Serves the sample website form at /demo/formulario-kimco.html to test the integration locally.
    var demo = Path.GetFullPath(Path.Combine(app.Environment.ContentRootPath, "../../../integracion-web"));
    if (Directory.Exists(demo))
        app.UseStaticFiles(new StaticFileOptions
        {
            FileProvider = new Microsoft.Extensions.FileProviders.PhysicalFileProvider(demo),
            RequestPath = "/demo",
        });
}

app.UseCors();
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();
app.MapControllers();

// Script the Kimco website includes to connect its existing contact form (see integracion-web/kimco-crm.js).
var connectorScript = ReadEmbedded("kimco-crm.js");
app.MapGet("/web/kimco-crm.js", (HttpContext ctx) =>
{
    ctx.Response.Headers.CacheControl = "public, max-age=3600";
    return Results.Text(connectorScript, "application/javascript; charset=utf-8");
}).AllowAnonymous().ExcludeFromDescription();

// Angular routes (/crm/leads, /admin/users…) load index.html; /api and /web keep returning real 404s.
// "nonfile" is essential: without it this endpoint also matches main-xxxx.js / styles-xxxx.css, and the
// static file middleware steps aside for matched endpoints, so the browser would get HTML instead of JS.
if (serveSpa)
    app.MapFallbackToFile("{*path:nonfile:regex(^(?!api/|web/).*$)}", "index.html");

app.Run();

static string ReadEmbedded(string name)
{
    using var stream = typeof(Program).Assembly.GetManifestResourceStream(name)
        ?? throw new InvalidOperationException($"Falta el recurso embebido {name}.");
    using var reader = new StreamReader(stream);
    return reader.ReadToEnd();
}
