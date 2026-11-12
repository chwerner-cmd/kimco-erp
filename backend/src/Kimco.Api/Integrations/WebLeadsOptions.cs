namespace Kimco.Api.Integrations;

/// <summary>"WebLeads" configuration section: how the public website form connects to the CRM.</summary>
public class WebLeadsOptions
{
    public const string CorsPolicy = "web-form";

    /// <summary>
    /// Site key the website sends (X-Api-Key header or "_key" form field). It is visible in the page source,
    /// so it identifies the form rather than being a secret; <see cref="AllowedOrigins"/> is what restricts use.
    /// </summary>
    public string ApiKey { get; set; } = "";

    /// <summary>Websites allowed to post from a browser, e.g. "https://www.kimco.cl". Empty = any origin (dev only).</summary>
    public string[] AllowedOrigins { get; set; } = [];

    /// <summary>Where plain HTML forms (no JavaScript) are redirected after sending. Must be on an allowed origin.</summary>
    public string? ThankYouUrl { get; set; }

    /// <summary>Public base URL of this API, shown on the integration page (e.g. "https://api.kimco.cl").</summary>
    public string? PublicApiUrl { get; set; }
}
