import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { LeadsApi } from '../core/api';
import { AuthService, Perm, errorMessage } from '../core/auth';
import { ToastService } from '../core/toast';
import { Icon } from '../shared/icon';
import { Avatar, Dialog } from '../shared/ui';
import { Brand } from '../shared/brand';
import { appVersion } from '../core/version';

interface NavItem {
  label: string;
  icon: string;
  link: string;
  perm?: string;
  badge?: () => number;
}

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Icon, Avatar, Dialog, ReactiveFormsModule, Brand],
  template: `
    <div class="shell" [class.nav-open]="navOpen()">
      <aside class="sidebar">
        <a class="brand" routerLink="/">
          <app-brand [height]="30" [dark]="true" />
          <small class="brand-sub">ERP</small>
        </a>

        <nav>
          @for (section of nav(); track section.title) {
            <div class="nav-section">
              @if (section.title) { <div class="nav-title">{{ section.title }}</div> }
              @for (item of section.items; track item.link) {
                <a [routerLink]="item.link" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: item.link === '/' }"
                   (click)="navOpen.set(false)">
                  <app-icon [name]="item.icon" [size]="18" />
                  <span>{{ item.label }}</span>
                  @if (item.badge && item.badge() > 0) { <span class="nav-badge">{{ item.badge() }}</span> }
                </a>
              }
            </div>
          }
        </nav>

        <div class="sidebar-footer">
          <button class="user-btn" (click)="menuOpen.set(!menuOpen())" [attr.aria-expanded]="menuOpen()">
            <app-avatar [name]="auth.user()?.fullName" [size]="34" />
            <span class="user-meta">
              <strong class="truncate">{{ auth.user()?.fullName }}</strong>
              <small class="truncate">{{ auth.user()?.role }}</small>
            </span>
            <app-icon name="chevron-down" />
          </button>
          @if (menuOpen()) {
            <div class="user-menu" role="menu">
              <button role="menuitem" (click)="openPassword()"><app-icon name="lock" /> Cambiar contraseña</button>
              <button role="menuitem" (click)="auth.logout()"><app-icon name="logout" /> Cerrar sesión</button>
            </div>
          }
          <div class="version" title="Versión del software web">Versión {{ version }}</div>
        </div>
      </aside>
      <div class="scrim" (click)="navOpen.set(false)"></div>

      <div class="main">
        <header class="topbar">
          <button class="btn btn-ghost btn-icon menu-btn" (click)="navOpen.set(true)" aria-label="Abrir menú"><app-icon name="menu" /></button>
          <div class="crumb">{{ title() }}</div>
          <div class="spacer"></div>
          @if (auth.can(P.LeadsManage)) {
            <a class="btn btn-sm hide-mobile" routerLink="/crm/leads" [queryParams]="{ new: 1 }"><app-icon name="inbox" /> Nuevo contacto</a>
          }
          @if (auth.can(P.ClientsManage)) {
            <a class="btn btn-primary btn-sm" routerLink="/crm/visit"><app-icon name="map-pin" /> Registrar visita</a>
          }
        </header>
        <main>
          <router-outlet />
        </main>
      </div>
    </div>

    <app-dialog [open]="pwdOpen()" (closed)="pwdOpen.set(false)" title="Cambiar contraseña" [width]="420">
      <form [formGroup]="pwdForm" (ngSubmit)="savePassword()" class="stack" id="pwd-form">
        @if (pwdError()) { <div class="alert alert-danger">{{ pwdError() }}</div> }
        <div class="field">
          <label for="cur" class="required">Contraseña actual</label>
          <input id="cur" type="password" class="input" formControlName="current" autocomplete="current-password" />
        </div>
        <div class="field">
          <label for="new" class="required">Nueva contraseña</label>
          <input id="new" type="password" class="input" formControlName="next" autocomplete="new-password" />
          <span class="hint">Mínimo 8 caracteres.</span>
        </div>
      </form>
      <div dialog-footer>
        <button class="btn" (click)="pwdOpen.set(false)">Cancelar</button>
        <button class="btn btn-primary" type="submit" form="pwd-form" [disabled]="pwdForm.invalid || saving()">Guardar</button>
      </div>
    </app-dialog>
  `,
  styles: `
    .shell { min-height: 100vh; }
    .sidebar { position: fixed; inset: 0 auto 0 0; width: var(--sidebar-w); background: var(--sidebar-bg); color: var(--sidebar-text);
      display: flex; flex-direction: column; z-index: 50; transition: transform .2s ease; }
    .brand { display: flex; align-items: center; gap: 10px; padding: 18px 18px 22px; color: #fff; text-decoration: none; }
    .brand-sub { font-size: 10px; letter-spacing: .14em; color: var(--sidebar-accent); border: 1px solid rgba(251,146,60,.4); border-radius: 4px; padding: 1px 5px; align-self: center; }
    nav { flex: 1; overflow-y: auto; padding: 0 10px; }
    .nav-section { margin-bottom: 18px; }
    .nav-title { font-size: 11px; text-transform: uppercase; letter-spacing: .08em; color: #71717a; padding: 0 10px 6px; font-weight: 600; }
    nav a { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border-radius: 8px; color: var(--sidebar-text); font-weight: 500;
      text-decoration: none; margin-bottom: 2px; transition: background .15s, color .15s; }
    nav a:hover { background: var(--sidebar-hover); color: #fff; }
    nav a.active { background: var(--sidebar-active); color: var(--sidebar-text-active); }
    nav a.active { box-shadow: inset 3px 0 0 var(--brand-logo); }
    nav a.active app-icon { color: var(--sidebar-accent); }
    .nav-badge { margin-left: auto; background: var(--brand-600); color: #fff; font-size: 11px; font-weight: 600; border-radius: 999px; padding: 1px 7px; }
    .sidebar-footer { position: relative; padding: 10px; border-top: 1px solid rgba(255,255,255,.08); }
    .user-btn { width: 100%; display: flex; align-items: center; gap: 10px; padding: 8px; border: 0; background: none; border-radius: 8px; color: #fff; cursor: pointer; text-align: left; }
    .user-btn:hover { background: var(--sidebar-hover); }
    .user-meta { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.25; }
    .user-meta small { color: var(--sidebar-text); font-size: 12px; }
    .version { padding: 2px 8px 0; font-size: 11px; color: var(--sidebar-text); opacity: .6; }
    .user-menu { position: absolute; bottom: calc(100% - 4px); left: 10px; right: 10px; background: var(--surface); border-radius: 10px; box-shadow: var(--shadow-lg); padding: 6px; z-index: 5; }
    .user-menu button { width: 100%; display: flex; align-items: center; gap: 8px; padding: 8px 10px; border: 0; background: none; border-radius: 6px; cursor: pointer; color: var(--text); }
    .user-menu button:hover { background: var(--surface-hover); }
    .main { margin-left: var(--sidebar-w); min-height: 100vh; display: flex; flex-direction: column; }
    .topbar { position: sticky; top: 0; z-index: 20; height: var(--topbar-h); display: flex; align-items: center; gap: 10px; padding: 0 28px;
      background: rgba(245, 247, 251, .85); backdrop-filter: blur(8px); border-bottom: 1px solid var(--border); }
    .crumb { font-weight: 600; color: var(--text-2); }
    .menu-btn { display: none; }
    .scrim { display: none; }
    @media (max-width: 960px) {
      .sidebar { transform: translateX(-100%); }
      .nav-open .sidebar { transform: none; box-shadow: var(--shadow-lg); }
      .nav-open .scrim { display: block; position: fixed; inset: 0; background: rgba(15,23,42,.4); z-index: 40; }
      .main { margin-left: 0; }
      .menu-btn { display: inline-flex; }
      .topbar { padding: 0 12px; }
    }
  `,
})
export class Shell {
  protected auth = inject(AuthService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private leadsApi = inject(LeadsApi);
  private toast = inject(ToastService);
  protected P = Perm;

  protected navOpen = signal(false);
  protected menuOpen = signal(false);
  protected version = appVersion;
  protected title = signal('');
  private newLeads = signal(0);

  protected nav = computed(() => {
    const sections: { title: string; items: NavItem[] }[] = [
      { title: '', items: [{ label: 'Inicio', icon: 'home', link: '/' }] },
      {
        title: 'CRM',
        items: [
          { label: 'Contactos web', icon: 'inbox', link: '/crm/leads', perm: Perm.LeadsView, badge: () => this.newLeads() },
          { label: 'Clientes', icon: 'building', link: '/crm/clients', perm: Perm.ClientsView },
          { label: 'Seguimientos', icon: 'calendar-check', link: '/crm/followups' },
        ],
      },
      {
        title: 'Ventas',
        items: [
          { label: 'Cotizaciones', icon: 'note', link: '/ventas/cotizaciones', perm: Perm.QuotesView },
          { label: 'Productos', icon: 'briefcase', link: '/ventas/productos', perm: Perm.QuotesView },
        ],
      },
      {
        title: 'Operaciones',
        items: [
          { label: 'Agenda', icon: 'calendar', link: '/operaciones/agenda', perm: Perm.ScheduleView },
          { label: 'Solicitudes web', icon: 'globe', link: '/operaciones/solicitudes-web', perm: Perm.ScheduleView },
          { label: 'App de terreno', icon: 'phone', link: '/terreno', perm: Perm.FieldWork },
        ],
      },
      {
        title: 'Finanzas',
        items: [{ label: 'Pagos', icon: 'wallet', link: '/finanzas/pagos', perm: Perm.PaymentsView }],
      },
      {
        title: 'Reportes',
        items: [{ label: 'Trabajo por cliente', icon: 'chart', link: '/reportes/clientes', perm: Perm.ReportsView }],
      },
      {
        title: 'Administración',
        items: [
          { label: 'Usuarios', icon: 'users', link: '/admin/users', perm: Perm.UsersView },
          { label: 'Roles y permisos', icon: 'shield', link: '/admin/roles', perm: Perm.RolesManage },
          { label: 'Empresa', icon: 'building', link: '/admin/empresa', perm: Perm.CompanyManage },
          { label: 'Formulario web', icon: 'globe', link: '/admin/web-form', perm: Perm.IntegrationsManage },
        ],
      },
    ];
    return sections
      .map((s) => ({ ...s, items: s.items.filter((i) => !i.perm || this.auth.can(i.perm)) }))
      .filter((s) => s.items.length > 0);
  });

  // Change password dialog
  private fb = inject(FormBuilder).nonNullable;
  protected pwdOpen = signal(false);
  protected saving = signal(false);
  protected pwdError = signal('');
  protected pwdForm = this.fb.group({
    current: ['', Validators.required],
    next: ['', [Validators.required, Validators.minLength(8)]],
  });

  constructor() {
    this.router.events
      .pipe(filter((e) => e instanceof NavigationEnd), takeUntilDestroyed())
      .subscribe(() => {
        this.updateTitle();
        this.refreshBadges();
        this.menuOpen.set(false);
      });
    this.updateTitle();
    this.refreshBadges();
  }

  protected openPassword() {
    this.menuOpen.set(false);
    this.pwdForm.reset();
    this.pwdError.set('');
    this.pwdOpen.set(true);
  }

  protected savePassword() {
    if (this.pwdForm.invalid) return;
    this.saving.set(true);
    const { current, next } = this.pwdForm.getRawValue();
    this.auth.changePassword(current, next).subscribe({
      next: () => {
        this.saving.set(false);
        this.pwdOpen.set(false);
        this.toast.success('Contraseña actualizada.');
      },
      error: (e) => {
        this.saving.set(false);
        this.pwdError.set(errorMessage(e));
      },
    });
  }

  private updateTitle() {
    let r = this.route.snapshot;
    while (r.firstChild) r = r.firstChild;
    this.title.set((r.data['title'] as string) ?? '');
  }

  private refreshBadges() {
    if (!this.auth.can(Perm.LeadsView)) return;
    this.leadsApi.summary().subscribe((s) => this.newLeads.set(s.New));
  }
}
