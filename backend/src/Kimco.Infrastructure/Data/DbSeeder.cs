using Kimco.Domain.Crm;
using Kimco.Domain.Sales;
using Kimco.Domain.Users;
using Microsoft.EntityFrameworkCore;

namespace Kimco.Infrastructure.Data;

public static class DbSeeder
{
    public const string AdminRoleName = "Administrador";
    public const string FieldRoleName = "Técnico de terreno";

    /// <summary>Ensures base roles and the first admin user exist. Safe to run on every startup.</summary>
    public static async Task SeedAsync(KimcoDbContext db, string adminEmail, string adminPassword,
        Func<string, string> hashPassword, bool includeDemoData)
    {
        var admin = await db.Roles.Include(r => r.Permissions).FirstOrDefaultAsync(r => r.Name == AdminRoleName);
        if (admin is null)
        {
            admin = NewRole(AdminRoleName, "Acceso total a la plataforma.", Permissions.All, isSystem: true);
            db.Roles.AddRange(
                admin,
                NewRole("Gerente comercial", "Supervisa al equipo comercial y toda la cartera.",
                [
                    Permissions.UsersView, Permissions.LeadsView, Permissions.LeadsManage, Permissions.ClientsView,
                    Permissions.ClientsManage, Permissions.FollowUpsManage, Permissions.CrmViewAll,
                    Permissions.QuotesView, Permissions.QuotesManage, Permissions.QuotesApprove, Permissions.ProductsManage,
                    Permissions.ScheduleView, Permissions.ScheduleManage, Permissions.ReportsView,
                ]),
                NewRole("Ejecutivo comercial", "Gestiona sus contactos, clientes, cotizaciones y seguimientos.",
                [
                    Permissions.LeadsView, Permissions.LeadsManage, Permissions.ClientsView,
                    Permissions.ClientsManage, Permissions.FollowUpsManage,
                    Permissions.QuotesView, Permissions.QuotesManage, Permissions.ScheduleView, Permissions.ScheduleManage,
                ]),
                NewRole("Solo lectura", "Consulta información sin modificarla.",
                [
                    Permissions.LeadsView, Permissions.ClientsView, Permissions.CrmViewAll,
                    Permissions.QuotesView, Permissions.ScheduleView, Permissions.ReportsView,
                ]));
        }
        else
        {
            // The admin role always gets permissions added to the catalog after it was created.
            foreach (var p in Permissions.All.Except(admin.Permissions.Select(x => x.Permission)))
                admin.Permissions.Add(new RolePermission { Permission = p });
        }
        // Added with the field app: created on existing installs too (only if missing, never modified).
        if (!await db.Roles.AnyAsync(r => r.Name == FieldRoleName))
            db.Roles.Add(NewRole(FieldRoleName, "Retira, entrega y registra ruedas y fotos desde la app de terreno.",
                [Permissions.ClientsView, Permissions.QuotesView, Permissions.ScheduleView, Permissions.FieldWork, Permissions.CrmViewAll]));
        await db.SaveChangesAsync();

        if (!await db.Users.AnyAsync())
        {
            db.Users.Add(new User
            {
                FullName = "Administrador Kimco",
                Email = adminEmail.ToLowerInvariant(),
                PasswordHash = hashPassword(adminPassword),
                JobTitle = "Administrador del sistema",
                RoleId = admin.Id,
            });
            await db.SaveChangesAsync();
        }

        if (includeDemoData && !await db.Clients.AnyAsync() && !await db.Leads.AnyAsync())
            await SeedDemoAsync(db);
    }

    private static Role NewRole(string name, string description, IEnumerable<string> perms, bool isSystem = false) => new()
    {
        Name = name,
        Description = description,
        IsSystem = isSystem,
        Permissions = perms.Select(p => new RolePermission { Permission = p }).ToList(),
    };

    private static async Task SeedDemoAsync(KimcoDbContext db)
    {
        var author = await db.Users.FirstAsync();
        var now = DateTime.UtcNow;

        db.Leads.AddRange(
            new Lead
            {
                FullName = "Marcela Rojas", Email = "mrojas@constructoraandes.cl", Phone = "+56 9 8765 4321",
                Company = "Constructora Andes", Subject = "Cotización",
                Message = "Hola, necesitamos cotizar insumos para una obra en Santiago. ¿Podrían contactarnos?",
                CreatedAt = now.AddHours(-3),
            },
            new Lead
            {
                FullName = "Jorge Fuentes", Email = "jfuentes@agricolasur.cl", Company = "Agrícola del Sur",
                Subject = "Información de productos", Message = "Quisiera recibir el catálogo actualizado.",
                CreatedAt = now.AddDays(-1),
            },
            new Lead
            {
                FullName = "Paula Contreras", Phone = "+56 2 2345 6789", Company = "Retail Norte SpA",
                Source = LeadSource.Phone, Status = LeadStatus.Contacted, AssignedToId = author.Id,
                Message = "Llamó para consultar por condiciones comerciales.", CreatedAt = now.AddDays(-4),
            });

        var client = new Client
        {
            Name = "Industrias Metalúrgicas Pacífico S.A.", TradeName = "Metal Pacífico", TaxId = "76.543.210-K",
            Industry = "Manufactura", Phone = "+56 2 2987 6543", City = "Santiago", Region = "Metropolitana",
            Status = ClientStatus.Active, Origin = LeadSource.Visit, OwnerId = author.Id, CreatedAt = now.AddDays(-20),
            Contacts =
            [
                new ClientContact { FullName = "Ricardo Soto", Position = "Jefe de compras", Email = "rsoto@metalpacifico.cl", Phone = "+56 9 1234 5678", IsPrimary = true },
                new ClientContact { FullName = "Ana Muñoz", Position = "Gerente de operaciones", Email = "amunoz@metalpacifico.cl" },
            ],
        };
        client.Activities.Add(new Activity
        {
            Type = ActivityType.Visit, Subject = "Visita a planta", AuthorId = author.Id, OccurredAt = now.AddDays(-6),
            Body = "Recorrimos la planta con Ricardo. Interés en reponer stock mensual; piden propuesta con despacho incluido.",
        });
        client.FollowUps.Add(new FollowUp
        {
            Title = "Enviar propuesta con despacho", DueAt = now.AddDays(-1), Priority = Priority.High,
            AssignedToId = author.Id, CreatedById = author.Id,
        });

        var prospect = new Client
        {
            Name = "Logística Central Ltda.", Industry = "Transporte", City = "Valparaíso", Region = "Valparaíso",
            Status = ClientStatus.Prospect, Origin = LeadSource.Visit, OwnerId = author.Id, CreatedAt = now.AddDays(-2),
            Contacts = [new ClientContact { FullName = "Felipe Araya", Position = "Gerente general", Phone = "+56 9 5555 1212", IsPrimary = true }],
        };
        prospect.Activities.Add(new Activity
        {
            Type = ActivityType.Visit, AuthorId = author.Id, OccurredAt = now.AddDays(-2),
            Body = "Primera visita. Están evaluando proveedores para el próximo trimestre.",
        });
        prospect.FollowUps.Add(new FollowUp
        {
            Title = "Llamar a Felipe para agendar reunión", DueAt = now.Date.AddHours(15),
            AssignedToId = author.Id, CreatedById = author.Id,
        });

        db.Clients.AddRange(client, prospect);
        await db.SaveChangesAsync();

        // ---------- Sales demo ----------
        // Reuse demo products that survived a data cleanup (limpiar-datos-prueba.sql keeps the catalog by default).
        var existing = await db.Products.ToDictionaryAsync(p => p.Code);
        Product Demo(Product p)
        {
            if (existing.TryGetValue(p.Code, out var found)) return found;
            db.Products.Add(p);
            return p;
        }
        var zfAuto = Demo(new Product { Code = "KIM-AUTO", Name = "Tratamiento KIMCO auto/SUV", Description = "Por rueda. Vehículos particulares y SUV.", Unit = ProductUnit.Wheel, UnitPrice = 19990, CountsWheels = true });
        var zfCarga = Demo(new Product { Code = "KIM-CARGA", Name = "Tratamiento KIMCO camioneta/carga", Description = "Por rueda. Camionetas y vehículos de carga.", Unit = ProductUnit.Wheel, UnitPrice = 18990, CountsWheels = true });
        var zfFlota = Demo(new Product { Code = "KIM-FLOTA", Name = "Tratamiento KIMCO flota (4 ruedas)", Description = "Por vehículo, mínimo 3 vehículos.", Unit = ProductUnit.Vehicle, UnitPrice = 69990, CountsWheels = true, WheelsPerUnit = 4 });
        var retiro = Demo(new Product { Code = "RET-ENT", Name = "Retiro y entrega a domicilio", Unit = ProductUnit.Service, UnitPrice = 15000 });

        db.Vehicles.AddRange(
            new Vehicle { ClientId = client.Id, Plate = "KXRT21", Type = VehicleType.Pickup, Brand = "Toyota", Model = "Hilux", Year = 2022 },
            new Vehicle { ClientId = client.Id, Plate = "LBCD45", Type = VehicleType.Pickup, Brand = "Mitsubishi", Model = "L200", Year = 2023 },
            new Vehicle { ClientId = client.Id, Plate = "HJKL98", Type = VehicleType.Truck, Brand = "Hyundai", Model = "HD78", Year = 2020, WheelCount = 6 });

        var quote = new Quote
        {
            ClientId = client.Id, ContactId = client.Contacts[0].Id, OwnerId = author.Id, Status = QuoteStatus.Approved,
            Title = "Tratamiento flota camionetas", IssueDate = now.AddDays(-3), ValidUntil = now.AddDays(12),
            SentAt = now.AddDays(-3), ApprovedAt = now.AddDays(-1),
            Terms = "Pago a 30 días. Incluye retiro y entrega en Santiago.",
            Lines =
            [
                QuoteMath.LineFrom(zfCarga, 14, 0, 1),
                QuoteMath.LineFrom(retiro, 1, 0, 2),
            ],
        };
        QuoteMath.Recalculate(quote, QuoteMath.DefaultTaxRate);
        db.Quotes.Add(quote);

        db.Appointments.Add(new Appointment
        {
            Type = AppointmentType.Pickup, ClientId = client.Id, Quote = quote, ScheduledAt = now.Date.AddDays(1).AddHours(13),
            Address = "Av. Industrial 1234, Quilicura", ContactName = "Ricardo Soto", ContactPhone = "+56 9 1234 5678",
            ExpectedTires = 14, AssignedToId = author.Id, CreatedById = author.Id,
            Notes = "Retirar neumáticos de las 3 camionetas y el camión.",
        });
        await db.SaveChangesAsync();
    }
}
