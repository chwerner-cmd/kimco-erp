import { Routes } from '@angular/router';
import { Perm, authGuard, permissionGuard } from './core/auth';
import { Shell } from './layout/shell';

export const routes: Routes = [
  { path: 'login', loadComponent: () => import('./features/auth/login').then((m) => m.Login), title: 'Ingresar · KIMCO' },
  // Printable quote, outside the app shell. Auth on the parent so the session is restored before the permission check.
  {
    path: 'ventas/cotizaciones/:id/imprimir',
    canActivate: [authGuard],
    children: [
      {
        path: '',
        canActivate: [permissionGuard(Perm.QuotesView)],
        loadComponent: () => import('./features/sales/quote-print').then((m) => m.QuotePrint),
        title: 'Cotización · KIMCO',
      },
    ],
  },
  // Final work report for the client (wheels, materials, photos), printable like the quote.
  {
    path: 'ventas/cotizaciones/:id/reporte',
    canActivate: [authGuard],
    children: [
      {
        path: '',
        canActivate: [permissionGuard(Perm.QuotesView)],
        loadComponent: () => import('./features/sales/quote-report').then((m) => m.QuoteReport),
        title: 'Reporte de trabajo · KIMCO',
      },
    ],
  },
  // Field app (mobile, installable): its own shell.
  {
    path: 'terreno',
    canActivate: [authGuard],
    loadComponent: () => import('./features/field/field-shell').then((m) => m.FieldShell),
    children: [
      {
        path: '',
        canActivate: [permissionGuard(Perm.FieldWork)],
        loadComponent: () => import('./features/field/field-home').then((m) => m.FieldHome),
        title: 'Terreno · KIMCO',
      },
      {
        path: 'trabajo/:id',
        canActivate: [permissionGuard(Perm.FieldWork)],
        loadComponent: () => import('./features/field/field-job').then((m) => m.FieldJob),
        title: 'Trabajo · KIMCO',
      },
    ],
  },
  {
    path: '',
    component: Shell,
    canActivate: [authGuard],
    children: [
      {
        path: '',
        loadComponent: () => import('./features/dashboard/dashboard').then((m) => m.DashboardPage),
        title: 'Inicio · KIMCO',
        data: { title: 'Inicio' },
      },
      {
        path: 'crm/leads',
        loadComponent: () => import('./features/crm/leads-list').then((m) => m.LeadsList),
        canActivate: [permissionGuard(Perm.LeadsView)],
        title: 'Contactos web · KIMCO',
        data: { title: 'CRM / Contactos web' },
      },
      {
        path: 'crm/leads/:id',
        loadComponent: () => import('./features/crm/lead-detail').then((m) => m.LeadDetailPage),
        canActivate: [permissionGuard(Perm.LeadsView)],
        title: 'Contacto · KIMCO',
        data: { title: 'CRM / Contactos web' },
      },
      {
        path: 'crm/clients',
        loadComponent: () => import('./features/crm/clients-list').then((m) => m.ClientsList),
        canActivate: [permissionGuard(Perm.ClientsView)],
        title: 'Clientes · KIMCO',
        data: { title: 'CRM / Clientes' },
      },
      {
        path: 'crm/clients/:id',
        loadComponent: () => import('./features/crm/client-detail').then((m) => m.ClientDetailPage),
        canActivate: [permissionGuard(Perm.ClientsView)],
        title: 'Cliente · KIMCO',
        data: { title: 'CRM / Clientes' },
      },
      {
        path: 'crm/visit',
        loadComponent: () => import('./features/crm/visit-form').then((m) => m.VisitForm),
        canActivate: [permissionGuard(Perm.ClientsManage)],
        title: 'Registrar visita · KIMCO',
        data: { title: 'CRM / Registrar visita' },
      },
      {
        path: 'crm/followups',
        loadComponent: () => import('./features/crm/followups-page').then((m) => m.FollowUpsPage),
        title: 'Seguimientos · KIMCO',
        data: { title: 'CRM / Seguimientos' },
      },
      {
        path: 'ventas/cotizaciones',
        loadComponent: () => import('./features/sales/quotes-list').then((m) => m.QuotesList),
        canActivate: [permissionGuard(Perm.QuotesView)],
        title: 'Cotizaciones · KIMCO',
        data: { title: 'Ventas / Cotizaciones' },
      },
      {
        path: 'ventas/cotizaciones/nueva',
        loadComponent: () => import('./features/sales/quote-editor').then((m) => m.QuoteEditor),
        canActivate: [permissionGuard(Perm.QuotesManage)],
        title: 'Nueva cotización · KIMCO',
        data: { title: 'Ventas / Nueva cotización' },
      },
      {
        path: 'ventas/cotizaciones/:id',
        loadComponent: () => import('./features/sales/quote-detail').then((m) => m.QuoteDetailPage),
        canActivate: [permissionGuard(Perm.QuotesView)],
        title: 'Cotización · KIMCO',
        data: { title: 'Ventas / Cotizaciones' },
      },
      {
        path: 'ventas/cotizaciones/:id/editar',
        loadComponent: () => import('./features/sales/quote-editor').then((m) => m.QuoteEditor),
        canActivate: [permissionGuard(Perm.QuotesManage)],
        title: 'Editar cotización · KIMCO',
        data: { title: 'Ventas / Editar cotización' },
      },
      {
        path: 'ventas/productos',
        loadComponent: () => import('./features/sales/products-page').then((m) => m.ProductsPage),
        canActivate: [permissionGuard(Perm.QuotesView)],
        title: 'Productos · KIMCO',
        data: { title: 'Ventas / Productos' },
      },
      {
        path: 'operaciones/agenda',
        loadComponent: () => import('./features/ops/schedule-page').then((m) => m.SchedulePage),
        canActivate: [permissionGuard(Perm.ScheduleView)],
        title: 'Agenda · KIMCO',
        data: { title: 'Operaciones / Agenda' },
      },
      {
        path: 'operaciones/solicitudes-web',
        loadComponent: () => import('./features/ops/web-bookings-page').then((m) => m.WebBookingsPage),
        canActivate: [permissionGuard(Perm.ScheduleView)],
        title: 'Solicitudes web · KIMCO',
        data: { title: 'Operaciones / Solicitudes web' },
      },
      {
        path: 'finanzas/pagos',
        loadComponent: () => import('./features/finance/payments-page').then((m) => m.PaymentsPage),
        canActivate: [permissionGuard(Perm.PaymentsView)],
        title: 'Pagos · KIMCO',
        data: { title: 'Finanzas / Pagos' },
      },
      {
        path: 'reportes/clientes',
        loadComponent: () => import('./features/reports/clients-report').then((m) => m.ClientsReport),
        canActivate: [permissionGuard(Perm.ReportsView)],
        title: 'Trabajo por cliente · KIMCO',
        data: { title: 'Reportes / Trabajo por cliente' },
      },
      {
        path: 'admin/users',
        loadComponent: () => import('./features/admin/users-page').then((m) => m.UsersPage),
        canActivate: [permissionGuard(Perm.UsersView)],
        title: 'Usuarios · KIMCO',
        data: { title: 'Administración / Usuarios' },
      },
      {
        path: 'admin/roles',
        loadComponent: () => import('./features/admin/roles-page').then((m) => m.RolesPage),
        canActivate: [permissionGuard(Perm.RolesManage)],
        title: 'Roles · KIMCO',
        data: { title: 'Administración / Roles y permisos' },
      },
      {
        path: 'admin/empresa',
        loadComponent: () => import('./features/admin/company-page').then((m) => m.CompanyPage),
        canActivate: [permissionGuard(Perm.CompanyManage)],
        title: 'Empresa · KIMCO',
        data: { title: 'Administración / Empresa' },
      },
      {
        path: 'admin/web-form',
        loadComponent: () => import('./features/admin/web-form-page').then((m) => m.WebFormPage),
        canActivate: [permissionGuard(Perm.IntegrationsManage)],
        title: 'Formulario web · KIMCO',
        data: { title: 'Configuración / Formulario web' },
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
