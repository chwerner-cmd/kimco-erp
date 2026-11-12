namespace Kimco.Domain.Users;

/// <summary>
/// Catalog of every permission in the platform. Roles are built by picking from this list,
/// so new modules only need to add their entries here (and to <see cref="Groups"/>).
/// </summary>
public static class Permissions
{
    public const string UsersView = "users.view";
    public const string UsersManage = "users.manage";
    public const string RolesManage = "roles.manage";

    public const string LeadsView = "crm.leads.view";
    public const string LeadsManage = "crm.leads.manage";
    public const string ClientsView = "crm.clients.view";
    public const string ClientsManage = "crm.clients.manage";
    public const string FollowUpsManage = "crm.followups.manage";
    /// <summary>Without it, a user only sees CRM records assigned to them (plus unassigned web leads).</summary>
    public const string CrmViewAll = "crm.viewall";

    public const string QuotesView = "sales.quotes.view";
    public const string QuotesManage = "sales.quotes.manage";
    /// <summary>Approve/reject quotes and attach the invoice that closes the job.</summary>
    public const string QuotesApprove = "sales.quotes.approve";
    public const string ProductsManage = "sales.products.manage";

    public const string ScheduleView = "ops.schedule.view";
    public const string ScheduleManage = "ops.schedule.manage";
    /// <summary>Field app: register movements and wheels with photos.</summary>
    public const string FieldWork = "ops.field";

    /// <summary>Invoices' balances and the payments received.</summary>
    public const string PaymentsView = "finance.payments.view";
    public const string PaymentsManage = "finance.payments.manage";

    public const string ReportsView = "reports.view";

    public const string IntegrationsManage = "settings.integrations";
    public const string CompanyManage = "settings.company";

    public record PermissionInfo(string Key, string Name, string Description);
    public record PermissionGroup(string Module, IReadOnlyList<PermissionInfo> Items);

    public static readonly IReadOnlyList<PermissionGroup> Groups =
    [
        new("Usuarios y seguridad",
        [
            new(UsersView, "Ver usuarios", "Consultar el listado y ficha de usuarios."),
            new(UsersManage, "Gestionar usuarios", "Crear, editar, activar/desactivar y restablecer contraseñas."),
            new(RolesManage, "Gestionar roles", "Crear roles y definir sus permisos."),
        ]),
        new("CRM",
        [
            new(LeadsView, "Ver contactos web", "Consultar los contactos que llegan desde la web y otros canales."),
            new(LeadsManage, "Gestionar contactos web", "Crear, asignar, cambiar estado y convertir contactos en clientes."),
            new(ClientsView, "Ver clientes", "Consultar clientes, sus contactos e historial."),
            new(ClientsManage, "Gestionar clientes", "Crear y editar clientes, contactos y registrar visitas."),
            new(FollowUpsManage, "Gestionar seguimientos", "Crear, reprogramar y completar seguimientos."),
            new(CrmViewAll, "Ver toda la cartera", "Ver registros de todo el equipo, no solo los asignados."),
        ]),
        new("Ventas",
        [
            new(QuotesView, "Ver cotizaciones", "Consultar cotizaciones, trabajos realizados y facturas asociadas."),
            new(QuotesManage, "Gestionar cotizaciones", "Crear, editar y enviar cotizaciones."),
            new(QuotesApprove, "Aprobar y cerrar cotizaciones", "Aprobar o rechazar cotizaciones y adjuntar la factura que cierra el trabajo."),
            new(ProductsManage, "Gestionar productos", "Crear y editar productos, servicios y precios."),
        ]),
        new("Operaciones",
        [
            new(ScheduleView, "Ver agenda", "Consultar retiros, entregas y trabajos agendados."),
            new(ScheduleManage, "Gestionar agenda", "Agendar, reprogramar y cancelar retiros, entregas y trabajos."),
            new(FieldWork, "App de terreno", "Registrar movimientos de neumáticos y ruedas trabajadas, con fotos."),
        ]),
        new("Finanzas",
        [
            new(PaymentsView, "Ver pagos", "Consultar facturas emitidas, sus saldos y los pagos recibidos."),
            new(PaymentsManage, "Registrar pagos", "Registrar y eliminar pagos de facturas."),
        ]),
        new("Reportes",
        [
            new(ReportsView, "Ver reportes", "Ver el resumen de trabajos y montos por cliente."),
        ]),
        new("Configuración",
        [
            new(CompanyManage, "Datos de la empresa", "Editar razón social, datos de facturación y cuenta para transferencias que salen en cotizaciones."),
            new(IntegrationsManage, "Integraciones", "Ver la configuración y el código para conectar el formulario del sitio web."),
        ]),
    ];

    public static IEnumerable<string> All => Groups.SelectMany(g => g.Items).Select(i => i.Key);

    public static bool IsValid(string key) => All.Contains(key);
}
