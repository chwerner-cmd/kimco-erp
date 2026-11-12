using System.Security.Cryptography;
using System.Text;
using Kimco.Api.Auth;
using Kimco.Domain.Sales;
using Microsoft.Extensions.Options;

namespace Kimco.Api.Infrastructure;

/// <summary>
/// Stores uploaded files on disk under Storage:Folder (default App_Data/archivos next to the app).
/// Names are generated (never taken from the client) so uploads can't escape the folder.
/// </summary>
public class FileStorage(IConfiguration config, IWebHostEnvironment env)
{
    public const long MaxBytes = 15 * 1024 * 1024;

    private static readonly Dictionary<string, string> PhotoTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        ["image/jpeg"] = ".jpg", ["image/png"] = ".png", ["image/webp"] = ".webp",
    };
    private static readonly Dictionary<string, string> DocumentTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        ["application/pdf"] = ".pdf", ["image/jpeg"] = ".jpg", ["image/png"] = ".png",
    };

    public string Root { get; } = config["Storage:Folder"] is { Length: > 0 } f
        ? f
        : Path.Combine(env.ContentRootPath, "App_Data", "archivos");

    /// <summary>Returns an error message in Spanish, or null when the file is acceptable.</summary>
    public static string? Validate(IFormFile? file, FileKind kind)
    {
        if (file is null || file.Length == 0) return "Adjunta un archivo.";
        if (file.Length > MaxBytes) return "El archivo supera los 15 MB.";
        var allowed = kind == FileKind.Photo ? PhotoTypes : DocumentTypes;
        return allowed.ContainsKey(file.ContentType)
            ? null
            : kind == FileKind.Photo ? "Solo se aceptan fotos JPG, PNG o WebP." : "Solo se aceptan archivos PDF, JPG o PNG.";
    }

    public async Task<StoredFile> SaveAsync(IFormFile file, FileKind kind, Guid userId, CancellationToken ct = default)
    {
        var ext = (kind == FileKind.Photo ? PhotoTypes : DocumentTypes)[file.ContentType];
        var stored = new StoredFile
        {
            Kind = kind,
            ContentType = file.ContentType.ToLowerInvariant(),
            Size = file.Length,
            UploadedById = userId,
            FileName = SafeName(file.FileName, ext),
        };
        stored.StoragePath = Path.Combine(DateTime.UtcNow.ToString("yyyy"), DateTime.UtcNow.ToString("MM"), stored.Id + ext);

        var full = FullPath(stored);
        Directory.CreateDirectory(Path.GetDirectoryName(full)!);
        await using var fs = new FileStream(full, FileMode.CreateNew);
        await file.CopyToAsync(fs, ct);
        return stored;
    }

    public string FullPath(StoredFile f) => Path.Combine(Root, f.StoragePath);

    public void Delete(StoredFile f)
    {
        var full = FullPath(f);
        if (File.Exists(full)) File.Delete(full);
    }

    private static string SafeName(string original, string ext)
    {
        var name = Path.GetFileNameWithoutExtension(original);
        name = new string(name.Where(c => char.IsLetterOrDigit(c) || c is '-' or '_' or ' ').ToArray()).Trim();
        if (name.Length == 0) name = "archivo";
        if (name.Length > 80) name = name[..80];
        return name + ext;
    }
}

/// <summary>
/// Short-lived signed URLs for files, so &lt;img src&gt; and download links work without the bearer token.
/// Signature = HMAC-SHA256(fileId|expiry) with the JWT key.
/// </summary>
public class FileUrlSigner(IOptions<JwtOptions> jwt)
{
    private readonly byte[] _key = Encoding.UTF8.GetBytes(jwt.Value.Key);

    public string Url(Guid fileId, TimeSpan? ttl = null)
    {
        var exp = DateTimeOffset.UtcNow.Add(ttl ?? TimeSpan.FromHours(4)).ToUnixTimeSeconds();
        return $"/api/files/{fileId}?exp={exp}&sig={Sign(fileId, exp)}";
    }

    public bool Verify(Guid fileId, long exp, string? sig)
    {
        if (string.IsNullOrEmpty(sig) || DateTimeOffset.UtcNow.ToUnixTimeSeconds() > exp) return false;
        return CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(Sign(fileId, exp)), Encoding.ASCII.GetBytes(sig));
    }

    private string Sign(Guid fileId, long exp)
    {
        var mac = HMACSHA256.HashData(_key, Encoding.UTF8.GetBytes($"{fileId:N}|{exp}"));
        return Convert.ToBase64String(mac).TrimEnd('=').Replace('+', '-').Replace('/', '_');
    }
}
