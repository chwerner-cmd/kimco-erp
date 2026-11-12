import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DashboardApi } from '../../core/api';
import { AuthService, Perm } from '../../core/auth';
import { timeAgo } from '../../core/format';
import { Dashboard } from '../../core/models';
import { Icon } from '../../shared/icon';
import { Avatar, EmptyState } from '../../shared/ui';
import { FollowUpDialogs, FollowUpItem } from '../crm/crm-shared';

@Component({
  selector: 'app-dashboard',
  imports: [RouterLink, Icon, Avatar, EmptyState, FollowUpItem, FollowUpDialogs],
  template: `
    <div class="page">
      <div class="page-header">
        <div>
          <h1>{{ greeting() }}, {{ firstName() }}</h1>
          <p class="subtitle">{{ today }}</p>
        </div>
      </div>

      @if (data(); as d) {
        <div class="tiles">
          @if (auth.can(P.LeadsView)) {
            <a class="tile" routerLink="/crm/leads">
              <span class="tile-icon info"><app-icon name="inbox" [size]="20" /></span>
              <span class="tile-value">{{ d.newLeads }}</span>
              <span class="tile-label">Contactos nuevos por atender</span>
            </a>
          }
          <a class="tile" routerLink="/crm/followups" [class.alert-tile]="d.overdueFollowUps > 0">
            <span class="tile-icon danger"><app-icon name="alert" [size]="20" /></span>
            <span class="tile-value">{{ d.overdueFollowUps }}</span>
            <span class="tile-label">Seguimientos atrasados</span>
          </a>
          <a class="tile" routerLink="/crm/followups">
            <span class="tile-icon warning"><app-icon name="calendar-check" [size]="20" /></span>
            <span class="tile-value">{{ d.todayFollowUps }}</span>
            <span class="tile-label">Seguimientos para hoy</span>
          </a>
          @if (auth.can(P.ClientsView)) {
            <a class="tile" routerLink="/crm/clients">
              <span class="tile-icon success"><app-icon name="building" [size]="20" /></span>
              <span class="tile-value">{{ d.activeClients }} <small>/ {{ d.prospects }} prosp.</small></span>
              <span class="tile-label">Clientes activos</span>
            </a>
          }
          <div class="tile">
            <span class="tile-icon violet"><app-icon name="map-pin" [size]="20" /></span>
            <span class="tile-value">{{ d.visitsThisMonth }}</span>
            <span class="tile-label">Tus visitas este mes</span>
          </div>
          @if (auth.can(P.QuotesView)) {
            <a class="tile" routerLink="/ventas/cotizaciones" [queryParams]="{ estado: 'Sent' }">
              <span class="tile-icon info"><app-icon name="note" [size]="20" /></span>
              <span class="tile-value">{{ d.quotesPending }}</span>
              <span class="tile-label">Cotizaciones por cerrar</span>
            </a>
            <a class="tile" routerLink="/ventas/cotizaciones" [queryParams]="{ estado: 'InProgress' }">
              <span class="tile-icon warning"><app-icon name="briefcase" [size]="20" /></span>
              <span class="tile-value">{{ d.jobsInProgress }}</span>
              <span class="tile-label">Trabajos aprobados / en curso</span>
            </a>
          }
          @if (auth.can(P.ScheduleView)) {
            <a class="tile" routerLink="/operaciones/agenda">
              <span class="tile-icon success"><app-icon name="calendar" [size]="20" /></span>
              <span class="tile-value">{{ d.appointmentsToday }}</span>
              <span class="tile-label">Retiros y entregas hoy</span>
            </a>
          }
        </div>

        <div class="split">
          <div class="card">
            <div class="card-header">
              <h2>Tu agenda</h2>
              <a routerLink="/crm/followups" class="small">Ver todo <app-icon name="arrow-right" [size]="12" /></a>
            </div>
            <div class="card-body agenda">
              @for (f of d.agenda; track f.id) {
                <app-followup-item [item]="f" (complete)="dialogs().openComplete($event)" (edit)="dialogs().openEdit($event)" />
              } @empty {
                <app-empty icon="calendar-check" title="Nada pendiente esta semana" text="Cuando registres una visita con seguimiento, aparecerá aquí." />
              }
            </div>
          </div>

          @if (auth.can(P.LeadsView)) {
            <div class="card">
              <div class="card-header">
                <h2>Nuevos contactos</h2>
                <a routerLink="/crm/leads" class="small">Bandeja <app-icon name="arrow-right" [size]="12" /></a>
              </div>
              <div class="leads">
                @for (l of d.recentLeads; track l.id) {
                  <a class="lead" [routerLink]="['/crm/leads', l.id]">
                    <app-avatar [name]="l.fullName" [size]="34" />
                    <span class="grow">
                      <strong class="truncate">{{ l.fullName }}</strong>
                      <span class="muted small truncate">{{ l.subject || l.company || l.email }}</span>
                    </span>
                    <span class="xs muted nowrap">{{ timeAgo(l.createdAt) }}</span>
                  </a>
                } @empty {
                  <app-empty icon="check-circle" title="Bandeja al día" text="No hay contactos nuevos sin atender." />
                }
              </div>
            </div>
          }
        </div>
      } @else {
        <div class="tiles">@for (i of [1, 2, 3, 4]; track i) { <div class="tile"><div class="skeleton" style="height: 60px"></div></div> }</div>
      }
    </div>
    <app-followup-dialogs (changed)="load()" />
  `,
  styles: `
    .tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 14px; margin-bottom: 20px; }
    .tile { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-lg); padding: 16px; display: flex; flex-direction: column;
      gap: 4px; color: var(--text); text-decoration: none; box-shadow: var(--shadow-sm); transition: border-color .15s, box-shadow .15s, transform .15s; }
    a.tile:hover { border-color: var(--brand-200); box-shadow: var(--shadow); text-decoration: none; transform: translateY(-1px); }
    .alert-tile { border-color: #f3c4c4; background: linear-gradient(180deg, #fff, #fff6f6); }
    .tile-icon { width: 38px; height: 38px; border-radius: 10px; display: grid; place-items: center; margin-bottom: 8px; }
    .tile-icon.info { background: var(--info-bg); color: var(--info); }
    .tile-icon.danger { background: var(--danger-bg); color: var(--danger); }
    .tile-icon.warning { background: var(--warning-bg); color: var(--warning); }
    .tile-icon.success { background: var(--success-bg); color: var(--success); }
    .tile-icon.violet { background: var(--violet-bg); color: var(--violet); }
    .tile-value { font-size: 28px; font-weight: 700; letter-spacing: -.02em; line-height: 1.1; }
    .tile-value small { font-size: 13px; font-weight: 500; color: var(--text-3); letter-spacing: 0; }
    .tile-label { color: var(--text-3); font-size: 13px; }
    .card-header a { display: inline-flex; align-items: center; gap: 4px; }
    .agenda { padding-top: 4px; padding-bottom: 4px; }
    .agenda app-followup-item { display: block; border-bottom: 1px solid var(--border); }
    .agenda app-followup-item:last-child { border-bottom: 0; }
    .leads { padding: 6px; }
    .lead { display: flex; align-items: center; gap: 10px; padding: 10px; border-radius: 8px; color: var(--text); text-decoration: none; }
    .lead:hover { background: var(--surface-hover); text-decoration: none; }
    .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    @media (max-width: 720px) {
      .tiles { grid-template-columns: 1fr 1fr; gap: 10px; }
      .tile { padding: 12px; }
      .tile-icon { width: 32px; height: 32px; margin-bottom: 4px; }
      .tile-value { font-size: 22px; }
    }
  `,
})
export class DashboardPage {
  protected auth = inject(AuthService);
  private api = inject(DashboardApi);
  protected dialogs = viewChild.required(FollowUpDialogs);
  protected P = Perm;
  protected timeAgo = timeAgo;

  protected data = signal<Dashboard | null>(null);
  protected firstName = computed(() => this.auth.user()?.fullName.split(' ')[0] ?? '');
  protected greeting = signal(this.computeGreeting());
  protected today = new Date().toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' }).replace(/^./, (c) => c.toUpperCase());

  constructor() {
    this.load();
  }

  protected load() {
    this.api.get().subscribe((d) => this.data.set(d));
  }

  private computeGreeting() {
    const h = new Date().getHours();
    return h < 12 ? 'Buenos días' : h < 20 ? 'Buenas tardes' : 'Buenas noches';
  }
}
