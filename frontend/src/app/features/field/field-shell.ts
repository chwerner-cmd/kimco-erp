import { Component, inject, signal } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { AuthService, Perm } from '../../core/auth';
import { Icon } from '../../shared/icon';
import { Avatar } from '../../shared/ui';
import { Brand } from '../../shared/brand';
import { appVersion } from '../../core/version';

/** Mobile layout for the field app: compact top bar, no sidebar, big touch targets. */
@Component({
  selector: 'app-field-shell',
  imports: [RouterOutlet, RouterLink, Icon, Avatar, Brand],
  template: `
    <div class="app">
      <header class="bar">
        <a routerLink="/terreno" class="brand"><app-brand [height]="26" [dark]="true" /><small>Terreno</small></a>
        <span class="spacer"></span>
        @if (!online()) { <span class="offline"><app-icon name="alert" [size]="14" /> Sin conexión</span> }
        @if (canInstall()) { <button class="install" (click)="install()"><app-icon name="plus" [size]="14" /> Instalar</button> }
        @if (hasErp) {
          <a routerLink="/" class="exit" title="Salir de la app de terreno"><app-icon name="arrow-left" [size]="14" /> ERP</a>
        } @else {
          <button class="exit" (click)="auth.logout()" title="Cerrar sesión"><app-icon name="logout" [size]="14" /> Salir</button>
        }
        <button class="me" (click)="menu.set(!menu())" aria-label="Menú de usuario">
          <app-avatar [name]="auth.user()?.fullName" [size]="32" />
        </button>
        @if (menu()) {
          <div class="menu" role="menu">
            <div class="who"><strong>{{ auth.user()?.fullName }}</strong><span class="muted small">{{ auth.user()?.role }}</span></div>
            @if (hasErp) { <a routerLink="/" (click)="menu.set(false)"><app-icon name="home" /> Volver al ERP</a> }
            <button (click)="auth.logout()"><app-icon name="logout" /> Cerrar sesión</button>
            <div class="muted xs version">Versión {{ version }}</div>
          </div>
        }
      </header>
      <main><router-outlet /></main>
    </div>
    @if (iosHelp()) {
      <div class="ios" (click)="iosHelp.set(false)">
        <div class="ios-card" (click)="$event.stopPropagation()">
          <h3>Instalar en iPhone</h3>
          <ol>
            <li>Toca el botón <strong>Compartir</strong> (cuadrado con flecha) en Safari.</li>
            <li>Elige <strong>«Agregar a inicio»</strong>.</li>
            <li>Abre Kimco desde el ícono de tu pantalla de inicio.</li>
          </ol>
          <button class="btn btn-primary btn-block" (click)="iosHelp.set(false)">Entendido</button>
        </div>
      </div>
    }
  `,
  styles: `
    :host { display: block; }
    .app { min-height: 100dvh; background: var(--bg); }
    .bar { position: sticky; top: 0; z-index: 30; display: flex; align-items: center; gap: 10px; height: 56px; padding: 0 14px;
      background: var(--sidebar-bg); color: #fff; padding-top: env(safe-area-inset-top); box-sizing: content-box; }
    .brand { display: flex; align-items: center; gap: 8px; color: #fff; text-decoration: none; font-weight: 700; font-size: 16px; }
    .brand small { font-weight: 600; font-size: 12px; color: var(--sidebar-accent); }
    .offline { display: inline-flex; gap: 4px; align-items: center; font-size: 12px; background: #b45309; padding: 3px 8px; border-radius: 999px; }
    .me { border: 0; background: none; padding: 0; cursor: pointer; }
    .menu { position: absolute; top: calc(100% + 6px); right: 10px; background: var(--surface); color: var(--text); border-radius: 12px; box-shadow: var(--shadow-lg); padding: 6px; min-width: 220px; }
    .who { display: flex; flex-direction: column; padding: 8px 10px 10px; border-bottom: 1px solid var(--border); margin-bottom: 4px; }
    .menu a, .menu button { display: flex; gap: 8px; align-items: center; width: 100%; padding: 12px 10px; border: 0; background: none; border-radius: 8px; color: var(--text); font-size: 15px; text-decoration: none; cursor: pointer; }
    .menu a:hover, .menu button:hover { background: var(--surface-hover); }
    .version { padding: 6px 10px 2px; border-top: 1px solid var(--border); margin-top: 4px; }
    main { padding-bottom: calc(24px + env(safe-area-inset-bottom)); }
    .exit { display: inline-flex; gap: 4px; align-items: center; height: 32px; padding: 0 12px; border-radius: 999px; border: 1px solid rgba(255,255,255,.3);
      background: none; color: #fff; font-size: 13px; font-weight: 600; text-decoration: none; cursor: pointer; }
    .install { display: inline-flex; gap: 4px; align-items: center; border: 1px solid rgba(255,255,255,.3); background: rgba(255,255,255,.1); color: #fff; border-radius: 999px; padding: 4px 10px; font-size: 13px; cursor: pointer; }
    .ios { position: fixed; inset: 0; background: rgba(15,23,42,.5); z-index: 200; display: flex; align-items: flex-end; }
    .ios-card { background: var(--surface); width: 100%; border-radius: 16px 16px 0 0; padding: 20px 20px calc(20px + env(safe-area-inset-bottom)); }
    .ios-card ol { padding-left: 20px; line-height: 1.8; }
  `,
})
export class FieldShell {
  protected auth = inject(AuthService);
  protected menu = signal(false);
  protected version = appVersion;
  protected online = signal(navigator.onLine);
  protected hasErp = [Perm.QuotesView, Perm.ClientsView, Perm.ScheduleView].some((p) => this.auth.can(p))
    && !this.isFieldOnly();

  protected iosHelp = signal(false);
  private installEvent: (Event & { prompt(): Promise<void> }) | null = null;
  private standalone = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  private ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  protected canInstall = signal(!this.standalone && this.ios);

  constructor() {
    window.addEventListener('online', () => this.online.set(true));
    window.addEventListener('offline', () => this.online.set(false));
    // Chrome/Android offers installation through this event; iOS has no API, so we show instructions instead.
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.installEvent = e as Event & { prompt(): Promise<void> };
      this.canInstall.set(!this.standalone);
    });
    window.addEventListener('appinstalled', () => this.canInstall.set(false));
  }

  protected async install() {
    if (this.installEvent) {
      await this.installEvent.prompt();
      this.installEvent = null;
      this.canInstall.set(false);
    } else if (this.ios) {
      this.iosHelp.set(true);
    }
  }

  private isFieldOnly() {
    // A pure field technician still has quotes/clients view (to see jobs), so "ERP" means having something to manage.
    return ![Perm.QuotesManage, Perm.ClientsManage, Perm.ScheduleManage, Perm.UsersView].some((p) => this.auth.can(p));
  }
}
