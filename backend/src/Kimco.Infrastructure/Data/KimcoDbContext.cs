using Kimco.Domain.Common;
using Kimco.Domain.Crm;
using Kimco.Domain.Sales;
using Kimco.Domain.Users;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;

namespace Kimco.Infrastructure.Data;

public class KimcoDbContext(DbContextOptions<KimcoDbContext> options) : DbContext(options)
{
    public DbSet<User> Users => Set<User>();
    public DbSet<Role> Roles => Set<Role>();
    public DbSet<Lead> Leads => Set<Lead>();
    public DbSet<Client> Clients => Set<Client>();
    public DbSet<ClientContact> ClientContacts => Set<ClientContact>();
    public DbSet<Activity> Activities => Set<Activity>();
    public DbSet<FollowUp> FollowUps => Set<FollowUp>();
    public DbSet<Product> Products => Set<Product>();
    public DbSet<Vehicle> Vehicles => Set<Vehicle>();
    public DbSet<Quote> Quotes => Set<Quote>();
    public DbSet<QuoteLine> QuoteLines => Set<QuoteLine>();
    public DbSet<QuoteMaterial> QuoteMaterials => Set<QuoteMaterial>();
    public DbSet<WheelRecord> WheelRecords => Set<WheelRecord>();
    public DbSet<TireMovement> TireMovements => Set<TireMovement>();
    public DbSet<Appointment> Appointments => Set<Appointment>();
    public DbSet<BookingRequest> BookingRequests => Set<BookingRequest>();
    public DbSet<StoredFile> Files => Set<StoredFile>();
    public DbSet<CompanyProfile> Company => Set<CompanyProfile>();
    public DbSet<Invoice> Invoices => Set<Invoice>();
    public DbSet<Payment> Payments => Set<Payment>();
    public DbSet<QuoteExpense> QuoteExpenses => Set<QuoteExpense>();
    public DbSet<WorkBatch> WorkBatches => Set<WorkBatch>();
    public DbSet<WorkBatchLine> WorkBatchLines => Set<WorkBatchLine>();
    public DbSet<WorkBatchMaterial> WorkBatchMaterials => Set<WorkBatchMaterial>();

    protected override void ConfigureConventions(ModelConfigurationBuilder builder)
    {
        // Enums as readable strings so the DB stays understandable and reordering enums is safe.
        builder.Properties<Enum>().HaveConversion<string>().HaveMaxLength(32);
        // Everything is stored in UTC; make sure it comes back flagged as UTC so the API serializes it with "Z".
        builder.Properties<DateTime>().HaveConversion<UtcConverter>();
        builder.Properties<DateTime?>().HaveConversion<NullableUtcConverter>();
    }

    private class UtcConverter() : ValueConverter<DateTime, DateTime>(
        v => v.Kind == DateTimeKind.Utc ? v : v.ToUniversalTime(),
        v => DateTime.SpecifyKind(v, DateTimeKind.Utc));

    private class NullableUtcConverter() : ValueConverter<DateTime?, DateTime?>(
        v => v.HasValue ? (v.Value.Kind == DateTimeKind.Utc ? v : v.Value.ToUniversalTime()) : v,
        v => v.HasValue ? DateTime.SpecifyKind(v.Value, DateTimeKind.Utc) : v);

    // SQL Server rejects several cascade paths reaching the same table (e.g. Client → Activities directly and
    // via Leads/Contacts). Only ownership links cascade; secondary links use ClientSetNull: EF nulls them on
    // tracked entities and the database itself takes no action, so code that deletes must clear them first.
    protected override void OnModelCreating(ModelBuilder b)
    {
        b.Entity<Role>(e =>
        {
            e.Property(x => x.Name).HasMaxLength(80).IsRequired();
            e.HasIndex(x => x.Name).IsUnique();
            e.Property(x => x.Description).HasMaxLength(300);
            e.HasMany(x => x.Permissions).WithOne().HasForeignKey(x => x.RoleId).OnDelete(DeleteBehavior.Cascade);
        });
        b.Entity<RolePermission>(e =>
        {
            e.HasKey(x => new { x.RoleId, x.Permission });
            e.Property(x => x.Permission).HasMaxLength(64);
        });

        b.Entity<User>(e =>
        {
            e.Property(x => x.FullName).HasMaxLength(120).IsRequired();
            e.Property(x => x.Email).HasMaxLength(160).IsRequired();
            e.HasIndex(x => x.Email).IsUnique();
            e.Property(x => x.Phone).HasMaxLength(40);
            e.Property(x => x.JobTitle).HasMaxLength(80);
            e.HasOne(x => x.Role).WithMany(r => r.Users).HasForeignKey(x => x.RoleId).OnDelete(DeleteBehavior.Restrict);
        });

        b.Entity<Lead>(e =>
        {
            e.Property(x => x.FullName).HasMaxLength(120).IsRequired();
            e.Property(x => x.Email).HasMaxLength(160);
            e.Property(x => x.Phone).HasMaxLength(40);
            e.Property(x => x.Company).HasMaxLength(160);
            e.Property(x => x.Subject).HasMaxLength(200);
            e.Property(x => x.Message).HasMaxLength(4000);
            e.Property(x => x.SourceDetail).HasMaxLength(200);
            e.HasIndex(x => x.Status);
            e.HasOne(x => x.AssignedTo).WithMany().HasForeignKey(x => x.AssignedToId).OnDelete(DeleteBehavior.ClientSetNull);
            e.HasOne(x => x.Client).WithMany().HasForeignKey(x => x.ClientId).OnDelete(DeleteBehavior.ClientSetNull);
        });

        b.Entity<Client>(e =>
        {
            e.Property(x => x.Name).HasMaxLength(160).IsRequired();
            e.Property(x => x.TradeName).HasMaxLength(160);
            e.Property(x => x.TaxId).HasMaxLength(20);
            e.HasIndex(x => x.TaxId);
            e.Property(x => x.Industry).HasMaxLength(80);
            e.Property(x => x.Email).HasMaxLength(160);
            e.Property(x => x.Phone).HasMaxLength(40);
            e.Property(x => x.Website).HasMaxLength(200);
            e.Property(x => x.Address).HasMaxLength(200);
            e.Property(x => x.City).HasMaxLength(80);
            e.Property(x => x.Region).HasMaxLength(80);
            e.Property(x => x.Notes).HasMaxLength(4000);
            e.HasOne(x => x.Owner).WithMany().HasForeignKey(x => x.OwnerId).OnDelete(DeleteBehavior.ClientSetNull);
            e.HasMany(x => x.Contacts).WithOne(c => c.Client).HasForeignKey(c => c.ClientId).OnDelete(DeleteBehavior.Cascade);
        });

        b.Entity<ClientContact>(e =>
        {
            e.Property(x => x.FullName).HasMaxLength(120).IsRequired();
            e.Property(x => x.Position).HasMaxLength(80);
            e.Property(x => x.Email).HasMaxLength(160);
            e.Property(x => x.Phone).HasMaxLength(40);
        });

        b.Entity<Activity>(e =>
        {
            e.Property(x => x.Subject).HasMaxLength(200);
            e.Property(x => x.Body).HasMaxLength(8000);
            e.HasIndex(x => x.OccurredAt);
            e.HasOne(x => x.Lead).WithMany(l => l.Activities).HasForeignKey(x => x.LeadId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(x => x.Client).WithMany(c => c.Activities).HasForeignKey(x => x.ClientId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(x => x.Contact).WithMany().HasForeignKey(x => x.ContactId).OnDelete(DeleteBehavior.ClientSetNull);
            e.HasOne(x => x.Author).WithMany().HasForeignKey(x => x.AuthorId).IsRequired(false).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.Quote).WithMany().HasForeignKey(x => x.QuoteId).OnDelete(DeleteBehavior.ClientSetNull);
        });

        b.Entity<FollowUp>(e =>
        {
            e.Property(x => x.Title).HasMaxLength(200).IsRequired();
            e.Property(x => x.Notes).HasMaxLength(4000);
            e.Property(x => x.Outcome).HasMaxLength(4000);
            e.HasIndex(x => new { x.Status, x.DueAt });
            e.HasOne(x => x.Lead).WithMany(l => l.FollowUps).HasForeignKey(x => x.LeadId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(x => x.Client).WithMany(c => c.FollowUps).HasForeignKey(x => x.ClientId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(x => x.AssignedTo).WithMany().HasForeignKey(x => x.AssignedToId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.Quote).WithMany().HasForeignKey(x => x.QuoteId).OnDelete(DeleteBehavior.ClientSetNull);
        });

        // ---------- Sales & operations ----------
        // Quotes and everything hanging from them use Restrict/ClientSetNull: jobs are never deleted once
        // work exists (only empty drafts), so no cascade paths are needed and SQL Server stays happy.

        b.HasSequence<int>("QuoteNumbers").StartsAt(1).IncrementsBy(1);

        b.Entity<CompanyProfile>(e =>
        {
            e.ToTable("CompanyProfile");
            e.Property(x => x.LegalName).HasMaxLength(200).IsRequired();
            e.Property(x => x.TradeName).HasMaxLength(120);
            e.Property(x => x.TaxId).HasMaxLength(20);
            e.Property(x => x.Activity).HasMaxLength(200);
            e.Property(x => x.Address).HasMaxLength(250);
            e.Property(x => x.City).HasMaxLength(80);
            e.Property(x => x.Phone).HasMaxLength(40);
            e.Property(x => x.Email).HasMaxLength(200);
            e.Property(x => x.Website).HasMaxLength(200);
            e.Property(x => x.BillingEmail).HasMaxLength(200);
            e.Property(x => x.BankName).HasMaxLength(80);
            e.Property(x => x.AccountType).HasMaxLength(40);
            e.Property(x => x.AccountNumber).HasMaxLength(40);
            e.Property(x => x.AccountHolder).HasMaxLength(200);
            e.Property(x => x.AccountHolderTaxId).HasMaxLength(20);
            e.Property(x => x.PaymentEmail).HasMaxLength(200);
            e.Property(x => x.PaymentTerms).HasMaxLength(500);
        });

        b.Entity<Product>(e =>
        {
            e.Property(x => x.Code).HasMaxLength(40).IsRequired();
            e.HasIndex(x => x.Code).IsUnique();
            e.Property(x => x.Name).HasMaxLength(160).IsRequired();
            e.Property(x => x.Description).HasMaxLength(1000);
            e.Property(x => x.UnitPrice).HasPrecision(18, 2);
        });

        b.Entity<Vehicle>(e =>
        {
            e.Property(x => x.Plate).HasMaxLength(12).IsRequired();
            e.HasIndex(x => new { x.ClientId, x.Plate }).IsUnique();
            e.Property(x => x.Brand).HasMaxLength(60);
            e.Property(x => x.Model).HasMaxLength(80);
            e.Property(x => x.Notes).HasMaxLength(1000);
            e.HasOne(x => x.Client).WithMany().HasForeignKey(x => x.ClientId).OnDelete(DeleteBehavior.Restrict);
        });

        b.Entity<Quote>(e =>
        {
            e.Property(x => x.Number).HasDefaultValueSql("NEXT VALUE FOR QuoteNumbers");
            e.HasIndex(x => x.Number).IsUnique();
            e.HasIndex(x => x.Status);
            e.Ignore(x => x.Code);
            e.Property(x => x.Title).HasMaxLength(200);
            e.Property(x => x.Notes).HasMaxLength(4000);
            e.Property(x => x.Terms).HasMaxLength(4000);
            e.Property(x => x.InvoiceNumber).HasMaxLength(200);
            e.Property(x => x.StatusReason).HasMaxLength(1000);
            e.Property(x => x.CustomerDocType).HasMaxLength(40);
            e.Property(x => x.CustomerDocNumber).HasMaxLength(60);
            e.Property(x => x.WorkNotes).HasMaxLength(4000);
            foreach (var p in new[] { nameof(Quote.Subtotal), nameof(Quote.Tax), nameof(Quote.Total), nameof(Quote.InvoiceAmount),
                         nameof(Quote.FinalSubtotal), nameof(Quote.FinalTax), nameof(Quote.FinalTotal) })
                e.Property(p).HasPrecision(18, 2);
            e.HasMany(x => x.Materials).WithOne().HasForeignKey(m => m.QuoteId).OnDelete(DeleteBehavior.Cascade);
            e.HasMany(x => x.Expenses).WithOne().HasForeignKey(m => m.QuoteId).OnDelete(DeleteBehavior.Cascade);
            e.Property(x => x.TaxRate).HasPrecision(5, 4);
            e.HasOne(x => x.Client).WithMany().HasForeignKey(x => x.ClientId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.Contact).WithMany().HasForeignKey(x => x.ContactId).OnDelete(DeleteBehavior.ClientSetNull);
            e.HasOne(x => x.Owner).WithMany().HasForeignKey(x => x.OwnerId).OnDelete(DeleteBehavior.ClientSetNull);
            e.HasMany(x => x.Lines).WithOne().HasForeignKey(l => l.QuoteId).OnDelete(DeleteBehavior.Cascade);
        });

        b.Entity<QuoteLine>(e =>
        {
            e.Property(x => x.Description).HasMaxLength(500).IsRequired();
            e.Property(x => x.Quantity).HasPrecision(18, 2);
            e.Property(x => x.UnitPrice).HasPrecision(18, 2);
            e.Property(x => x.DiscountPercent).HasPrecision(5, 2);
            e.Property(x => x.LineTotal).HasPrecision(18, 2);
            e.Property(x => x.FinalQuantity).HasPrecision(18, 2);
            e.Property(x => x.FinalLineTotal).HasPrecision(18, 2);
            e.HasOne(x => x.Product).WithMany().HasForeignKey(x => x.ProductId).OnDelete(DeleteBehavior.ClientSetNull);
        });

        b.Entity<QuoteExpense>(e =>
        {
            e.Property(x => x.Concept).HasMaxLength(200).IsRequired();
            e.Property(x => x.Quantity).HasPrecision(18, 2);
            e.Property(x => x.UnitCost).HasPrecision(18, 2);
            e.Property(x => x.Total).HasPrecision(18, 2);
        });

        b.Entity<Invoice>(e =>
        {
            e.Property(x => x.Number).HasMaxLength(40).IsRequired();
            e.Property(x => x.Amount).HasPrecision(18, 2);
            e.Property(x => x.Notes).HasMaxLength(1000);
            e.HasIndex(x => x.Number);
            e.HasIndex(x => x.ClientId);
            e.HasOne(x => x.Quote).WithMany(q => q.Invoices).HasForeignKey(x => x.QuoteId).OnDelete(DeleteBehavior.Restrict);
            e.HasMany(x => x.Payments).WithOne(p => p.Invoice).HasForeignKey(p => p.InvoiceId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.WorkBatch).WithMany().HasForeignKey(x => x.WorkBatchId).OnDelete(DeleteBehavior.Restrict);
        });

        b.Entity<WorkBatch>(e =>
        {
            e.Property(x => x.Notes).HasMaxLength(4000);
            e.Property(x => x.Subtotal).HasPrecision(18, 2);
            e.Property(x => x.Tax).HasPrecision(18, 2);
            e.Property(x => x.Total).HasPrecision(18, 2);
            e.HasIndex(x => new { x.QuoteId, x.Number }).IsUnique();
            e.HasOne(x => x.Quote).WithMany(q => q.Batches).HasForeignKey(x => x.QuoteId).OnDelete(DeleteBehavior.Restrict);
            e.HasMany(x => x.Lines).WithOne().HasForeignKey(l => l.WorkBatchId).OnDelete(DeleteBehavior.Cascade);
            e.HasMany(x => x.Materials).WithOne().HasForeignKey(m => m.WorkBatchId).OnDelete(DeleteBehavior.Cascade);
        });

        b.Entity<WorkBatchLine>(e =>
        {
            e.Property(x => x.Quantity).HasPrecision(18, 2);
            e.Property(x => x.LineTotal).HasPrecision(18, 2);
            e.HasOne<QuoteLine>().WithMany().HasForeignKey(x => x.QuoteLineId).OnDelete(DeleteBehavior.Restrict);
        });

        b.Entity<WorkBatchMaterial>(e =>
        {
            e.Property(x => x.Description).HasMaxLength(200).IsRequired();
            e.Property(x => x.Quantity).HasPrecision(18, 2);
            e.Property(x => x.Unit).HasMaxLength(20);
        });

        b.Entity<Payment>(e =>
        {
            e.Property(x => x.Amount).HasPrecision(18, 2);
            e.Property(x => x.Reference).HasMaxLength(100);
            e.Property(x => x.Notes).HasMaxLength(1000);
            e.HasIndex(x => x.Date);
        });

        b.Entity<QuoteMaterial>(e =>
        {
            e.Property(x => x.Description).HasMaxLength(200).IsRequired();
            e.Property(x => x.Quantity).HasPrecision(18, 2);
            e.Property(x => x.Unit).HasMaxLength(20);
        });

        b.Entity<WheelRecord>(e =>
        {
            e.Property(x => x.Plate).HasMaxLength(12);
            e.Property(x => x.Position).HasMaxLength(60);
            e.Property(x => x.TireBrand).HasMaxLength(60);
            e.Property(x => x.TireSize).HasMaxLength(40);
            e.Property(x => x.Serial).HasMaxLength(60);
            e.Property(x => x.ProductQuantity).HasPrecision(18, 2);
            e.Property(x => x.Notes).HasMaxLength(2000);
            e.HasIndex(x => x.ClientId);
            e.HasIndex(x => x.Plate);
            e.HasOne(x => x.Quote).WithMany(q => q.Wheels).HasForeignKey(x => x.QuoteId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.Vehicle).WithMany().HasForeignKey(x => x.VehicleId).OnDelete(DeleteBehavior.ClientSetNull);
            e.HasOne(x => x.Product).WithMany().HasForeignKey(x => x.ProductId).OnDelete(DeleteBehavior.ClientSetNull);
            e.HasOne(x => x.WorkedBy).WithMany().HasForeignKey(x => x.WorkedById).OnDelete(DeleteBehavior.Restrict);
            e.HasMany(x => x.Photos).WithOne().HasForeignKey(f => f.WheelRecordId).OnDelete(DeleteBehavior.ClientSetNull);
            e.HasOne<WorkBatch>().WithMany().HasForeignKey(x => x.WorkBatchId).OnDelete(DeleteBehavior.ClientSetNull);
            e.HasIndex(x => x.WorkBatchId);
        });

        b.Entity<TireMovement>(e =>
        {
            e.Property(x => x.Location).HasMaxLength(200);
            e.Property(x => x.CounterpartName).HasMaxLength(120);
            e.Property(x => x.CounterpartId).HasMaxLength(20);
            e.Property(x => x.Notes).HasMaxLength(2000);
            e.HasIndex(x => x.ClientId);
            e.HasOne(x => x.Quote).WithMany(q => q.Movements).HasForeignKey(x => x.QuoteId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.Appointment).WithMany().HasForeignKey(x => x.AppointmentId).OnDelete(DeleteBehavior.ClientSetNull);
            e.HasOne(x => x.RegisteredBy).WithMany().HasForeignKey(x => x.RegisteredById).OnDelete(DeleteBehavior.Restrict);
            e.HasMany(x => x.Photos).WithOne().HasForeignKey(f => f.MovementId).OnDelete(DeleteBehavior.ClientSetNull);
        });

        b.Entity<Appointment>(e =>
        {
            e.Property(x => x.Address).HasMaxLength(250);
            e.Property(x => x.ContactName).HasMaxLength(120);
            e.Property(x => x.ContactPhone).HasMaxLength(40);
            e.Property(x => x.Notes).HasMaxLength(2000);
            e.HasIndex(x => new { x.Status, x.ScheduledAt });
            e.HasOne(x => x.Client).WithMany().HasForeignKey(x => x.ClientId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.Quote).WithMany(q => q.Appointments).HasForeignKey(x => x.QuoteId).OnDelete(DeleteBehavior.ClientSetNull);
            e.HasOne(x => x.AssignedTo).WithMany().HasForeignKey(x => x.AssignedToId).OnDelete(DeleteBehavior.ClientSetNull);
        });

        b.Entity<BookingRequest>(e =>
        {
            e.Property(x => x.Code).HasMaxLength(20).IsRequired();
            e.HasIndex(x => x.Code).IsUnique();
            e.Property(x => x.VehicleType).HasMaxLength(40).IsRequired();
            e.Property(x => x.TireSize).HasMaxLength(60);
            e.Property(x => x.Plate).HasMaxLength(20);
            e.Property(x => x.PreferredWindow).HasMaxLength(20);
            e.Property(x => x.FullName).HasMaxLength(120).IsRequired();
            e.Property(x => x.Email).HasMaxLength(160);
            e.Property(x => x.Phone).HasMaxLength(40).IsRequired();
            e.Property(x => x.Company).HasMaxLength(160);
            e.Property(x => x.CompanyTaxId).HasMaxLength(20);
            e.Property(x => x.Commune).HasMaxLength(80);
            e.Property(x => x.Notes).HasMaxLength(1000);
            e.Property(x => x.SourceDetail).HasMaxLength(200);
            e.Property(x => x.ReviewNote).HasMaxLength(500);
            e.HasIndex(x => new { x.Status, x.RequestedStart });
            e.HasOne(x => x.Lead).WithMany().HasForeignKey(x => x.LeadId).OnDelete(DeleteBehavior.ClientSetNull);
            e.HasOne(x => x.Client).WithMany().HasForeignKey(x => x.ClientId).OnDelete(DeleteBehavior.ClientSetNull);
            e.HasOne(x => x.Appointment).WithMany().HasForeignKey(x => x.AppointmentId).OnDelete(DeleteBehavior.ClientSetNull);
            e.HasOne(x => x.ReviewedBy).WithMany().HasForeignKey(x => x.ReviewedById).OnDelete(DeleteBehavior.ClientSetNull);
        });

        b.Entity<StoredFile>(e =>
        {
            e.ToTable("Files");
            e.Property(x => x.FileName).HasMaxLength(200).IsRequired();
            e.Property(x => x.ContentType).HasMaxLength(100).IsRequired();
            e.Property(x => x.StoragePath).HasMaxLength(300).IsRequired();
            e.HasIndex(x => x.QuoteId);
        });
    }

    public override Task<int> SaveChangesAsync(CancellationToken ct = default)
    {
        foreach (var entry in ChangeTracker.Entries<Entity>())
        {
            if (entry.State == EntityState.Modified) entry.Entity.UpdatedAt = DateTime.UtcNow;
        }
        return base.SaveChangesAsync(ct);
    }
}
