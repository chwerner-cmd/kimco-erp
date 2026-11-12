using Kimco.Infrastructure.Data;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;

namespace Kimco.Api.Infrastructure;

/// <summary>
/// Optional daily full backup (BACKUP DATABASE ... COPY_ONLY) for a self-managed SQL Server, e.g. on EC2 or
/// SQL Express without SQL Agent. Enabled when Backup:Folder is set. The folder is a path ON THE SQL SERVER
/// machine, writable by the SQL Server service account. Leave it empty on Amazon RDS: RDS does not allow
/// BACKUP TO DISK and already keeps automated backups.
/// </summary>
public class DatabaseBackupService(IServiceScopeFactory scopes, IConfiguration config, ILogger<DatabaseBackupService> log)
    : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        var folder = config["Backup:Folder"];
        if (string.IsNullOrWhiteSpace(folder)) return;
        var keepDays = config.GetValue("Backup:KeepDays", 30);

        // First copy shortly after startup (so a fresh deploy is covered), then once a day.
        await Task.Delay(TimeSpan.FromMinutes(1), ct);
        while (!ct.IsCancellationRequested)
        {
            try
            {
                using var scope = scopes.CreateScope();
                var db = scope.ServiceProvider.GetRequiredService<KimcoDbContext>();
                var name = new SqlConnectionStringBuilder(db.Database.GetConnectionString()).InitialCatalog;
                var file = Path.Combine(folder, $"{name}-{DateTime.Now:yyyyMMdd-HHmm}.bak");

                db.Database.SetCommandTimeout(TimeSpan.FromMinutes(10));
                // The database name is an identifier (cannot be a parameter); QUOTENAME-style escaping keeps it safe.
                var quoted = "[" + name.Replace("]", "]]") + "]";
                await db.Database.ExecuteSqlRawAsync(
                    $"BACKUP DATABASE {quoted} TO DISK = @p0 WITH COPY_ONLY, INIT, CHECKSUM", [file], ct);
                log.LogInformation("Database backup written to {File}", file);
                DeleteOldBackups(folder, name, keepDays);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                log.LogError(ex, "Database backup failed");
            }
            await Task.Delay(TimeSpan.FromHours(24), ct);
        }
    }

    /// <summary>
    /// The .bak files are written by the SQL Server service, so this app may not be able to see or delete them
    /// (other machine, or a folder only SQL Server can read). That is not a backup failure: just warn.
    /// </summary>
    private void DeleteOldBackups(string folder, string name, int keepDays)
    {
        try
        {
            foreach (var old in new DirectoryInfo(folder).GetFiles($"{name}-*.bak")
                         .Where(f => f.CreationTimeUtc < DateTime.UtcNow.AddDays(-keepDays)))
                old.Delete();
        }
        catch (Exception ex) when (ex is UnauthorizedAccessException or IOException)
        {
            log.LogWarning("Could not clean up backups older than {Days} days in {Folder}: {Error}. Delete them manually or grant this app access.",
                keepDays, folder, ex.Message);
        }
    }
}
