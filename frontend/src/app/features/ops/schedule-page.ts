import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { UsersApi } from '../../core/api';
import { AuthService, Perm, errorMessage } from '../../core/auth';
import { formatTime } from '../../core/format';
import { AppointmentsApi } from '../../core/sales-api';
import { APPOINTMENT_STATUS, APPOINTMENT_TYPE } from '../../core/sales-format';
import { Appointment, AppointmentStatus } from '../../core/sales-models';
import { ToastService } from '../../core/toast';
import { Icon } from '../../shared/icon';
import { Avatar } from '../../shared/ui';
import { AppointmentDialog } from '../sales/sales-shared';

interface Day {
  date: Date;
  label: string;
  isToday: boolean;
  items: Appointment[];
}

/** Week agenda of pickups, deliveries and on-site work. */
@Component({
  selector: 'app-schedule-page',
  imports: [FormsModule, RouterLink, Icon, Avatar, AppointmentDialog],
  template: `
    <div class="page wide">
      <div class="page-header">
        <div>
          <h1>Agenda</h1>
          <p class="subtitle">Retiros, entregas y trabajos en terreno. Cada responsable los ve en su app de terreno.</p>
        </div>
        @if (canManage) {
          <div class="actions"><button class="btn btn-primary" (click)="dialog().openCreate()"><app-icon name="plus" /> Agendar</button></div>
        }
      </div>

      <div class="card">
        <div class="toolbar">
          <div class="row">
            <button class="btn btn-sm btn-icon" (click)="shift(-7)" aria-label="Semana anterior"><app-icon name="chevron-left" /></button>
            <button class="btn btn-sm" (click)="goToday()">Hoy</button>
            <button class="btn btn-sm btn-icon" (click)="shift(7)" aria-label="Semana siguiente"><app-icon name="chevron-right" /></button>
            <strong class="range">{{ rangeLabel() }}</strong>
          </div>
          <div class="spacer"></div>
          <select class="select" [ngModel]="who()" (ngModelChange)="who.set($event); load()" aria-label="Responsable">
            <option value="">Todo el equipo</option>
            @for (u of users(); track u.id) { <option [value]="u.id">{{ u.fullName }}</option> }
          </select>
          <label class="switch small"><input type="checkbox" [ngModel]="showCancelled()" (ngModelChange)="showCancelled.set($event); load()" /> Ver canceladas</label>
        </div>

        <div class="week">
          @for (d of days(); track d.label) {
            <div class="day" [class.today]="d.isToday">
              <div class="day-head">{{ d.label }}</div>
              @for (a of d.items; track a.id) {
                <button class="appt" [class]="'s-' + a.status" (click)="select(a)">
                  <div class="row">
                    <app-icon [name]="AT[a.type].icon" [size]="13" />
                    <strong>{{ time(a.scheduledAt) }}</strong>
                    <span class="type">{{ AT[a.type].label }}</span>
                  </div>
                  <div class="client truncate">{{ a.clientName }}</div>
                  @if (a.expectedTires) { <div class="xs muted">{{ a.expectedTires }} neumáticos</div> }
                  <div class="row foot">
                    @if (a.assignedTo) { <app-avatar [name]="a.assignedTo.fullName" [size]="18" /> } @else { <span class="xs warn">Sin asignar</span> }
                    @if (a.status !== 'Scheduled') { <span class="xs">{{ AS[a.status].label }}</span> }
                  </div>
                </button>
              } @empty {
                <div class="none">—</div>
              }
            </div>
          }
        </div>
      </div>
    </div>

    @if (selected(); as a) {
      <div class="sheet-backdrop" (click)="selected.set(null)"></div>
      <aside class="sheet" role="dialog" aria-label="Detalle del agendamiento">
        <div class="row">
          <span class="icon-box"><app-icon [name]="AT[a.type].icon" /></span>
          <div class="grow">
            <h2>{{ AT[a.type].label }}</h2>
            <span class="badge" [class]="AS[a.status].badge">{{ AS[a.status].label }}</span>
          </div>
          <button class="btn btn-ghost btn-icon" (click)="selected.set(null)" aria-label="Cerrar"><app-icon name="x" /></button>
        </div>
        <dl class="dl mt-4">
          <dt>Cuándo</dt><dd>{{ longDate(a.scheduledAt) }} · {{ a.durationMinutes }} min</dd>
          <dt>Cliente</dt><dd><a [routerLink]="['/crm/clients', a.clientId]">{{ a.clientName }}</a></dd>
          <dt>Trabajo</dt><dd>@if (a.quoteId) { <a [routerLink]="['/ventas/cotizaciones', a.quoteId]">{{ a.quoteCode }}</a> } @else { — }</dd>
          <dt>Dirección</dt><dd>@if (a.address) { <a [href]="mapsUrl(a.address)" target="_blank" rel="noopener">{{ a.address }}</a> } @else { — }</dd>
          <dt>Contacto</dt><dd>{{ a.contactName || '—' }} @if (a.contactPhone) { · <a [href]="'tel:' + a.contactPhone">{{ a.contactPhone }}</a> }</dd>
          <dt>Neumáticos</dt><dd>{{ a.expectedTires ?? '—' }}</dd>
          <dt>Responsable</dt><dd>{{ a.assignedTo?.fullName || 'Sin asignar' }}</dd>
          @if (a.notes) { <dt>Indicaciones</dt><dd class="pre-line">{{ a.notes }}</dd> }
        </dl>
        @if (canManage) {
          <div class="sheet-actions">
            @if (a.status === 'Scheduled') { <button class="btn" (click)="setStatus(a, 'Confirmed')"><app-icon name="check" /> Confirmada con cliente</button> }
            @if (a.status === 'Scheduled' || a.status === 'Confirmed') {
              <button class="btn" (click)="selected.set(null); dialog().openEdit(a)"><app-icon name="edit" /> Reprogramar / editar</button>
              <button class="btn" (click)="setStatus(a, 'Done')">Marcar realizada</button>
              <button class="btn" (click)="setStatus(a, 'NoShow')">No se realizó</button>
              <button class="btn btn-danger" (click)="setStatus(a, 'Cancelled')">Cancelar</button>
            } @else {
              <button class="btn" (click)="setStatus(a, 'Scheduled')"><app-icon name="refresh" /> Volver a agendada</button>
            }
          </div>
          <p class="xs muted mt-2">Al registrar el retiro o la entrega en la app de terreno, el agendamiento se marca como realizado automáticamente.</p>
        }
      </aside>
    }

    <app-appointment-dialog (saved)="load()" />
  `,
  styles: `
    .wide { max-width: 1500px; }
    .range { margin-left: 8px; }
    .toolbar .select { min-width: 180px; }
    .week { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); }
    .day { border-right: 1px solid var(--border); min-height: 320px; padding: 8px; display: flex; flex-direction: column; gap: 6px; }
    .day:last-child { border-right: 0; }
    .day.today { background: var(--brand-50); }
    .day-head { font-size: 12px; font-weight: 600; color: var(--text-2); text-transform: capitalize; padding: 2px 2px 6px; }
    .today .day-head { color: var(--brand-700); }
    .appt { text-align: left; border: 1px solid var(--border); border-left: 3px solid var(--brand-500); background: var(--surface); border-radius: 8px; padding: 6px 8px; cursor: pointer; display: flex; flex-direction: column; gap: 2px; font-size: 12.5px; }
    .appt:hover { box-shadow: var(--shadow); }
    .appt .row { gap: 6px; }
    .type { color: var(--text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .client { font-weight: 500; }
    .foot { justify-content: space-between; margin-top: 2px; }
    .warn { color: var(--warning); }
    .s-Confirmed { border-left-color: var(--violet); }
    .s-Done { border-left-color: var(--success); opacity: .75; }
    .s-Cancelled, .s-NoShow { border-left-color: var(--border-strong); opacity: .55; text-decoration: line-through; }
    .none { color: var(--border-strong); text-align: center; padding-top: 12px; }
    .sheet-backdrop { position: fixed; inset: 0; background: rgba(15,23,42,.3); z-index: 60; }
    .sheet { position: fixed; top: 0; right: 0; bottom: 0; width: min(420px, 100vw); background: var(--surface); z-index: 61; box-shadow: var(--shadow-lg); padding: 20px; overflow-y: auto; }
    .icon-box { width: 40px; height: 40px; border-radius: 10px; background: var(--brand-50); color: var(--brand-600); display: grid; place-items: center; }
    .grow { flex: 1; }
    .sheet-actions { display: flex; flex-direction: column; gap: 8px; margin-top: 20px; }
    @media (max-width: 1000px) {
      .week { grid-template-columns: 1fr; }
      .day { border-right: 0; border-bottom: 1px solid var(--border); min-height: 0; }
      .none { display: none; }
    }
  `,
})
export class SchedulePage {
  private api = inject(AppointmentsApi);
  private toast = inject(ToastService);
  protected dialog = viewChild.required(AppointmentDialog);
  protected canManage = inject(AuthService).can(Perm.ScheduleManage);
  protected users = toSignal(inject(UsersApi).lookup(), { initialValue: [] });
  protected AT = APPOINTMENT_TYPE;
  protected AS = APPOINTMENT_STATUS;

  protected weekStart = signal(this.monday(new Date()));
  protected who = signal('');
  protected showCancelled = signal(false);
  protected items = signal<Appointment[]>([]);
  protected selected = signal<Appointment | null>(null);

  protected days = computed<Day[]>(() => {
    const start = this.weekStart();
    const today = new Date().toDateString();
    return Array.from({ length: 7 }, (_, i) => {
      const date = new Date(start);
      date.setDate(start.getDate() + i);
      return {
        date,
        label: date.toLocaleDateString('es-CL', { weekday: 'short', day: 'numeric', month: 'short' }),
        isToday: date.toDateString() === today,
        items: this.items().filter((a) => new Date(a.scheduledAt).toDateString() === date.toDateString()),
      };
    });
  });
  protected rangeLabel = computed(() => {
    const s = this.weekStart();
    const e = new Date(s);
    e.setDate(s.getDate() + 6);
    const f = (d: Date) => d.toLocaleDateString('es-CL', { day: 'numeric', month: 'short' });
    return `${f(s)} – ${f(e)} ${e.getFullYear()}`;
  });

  constructor() {
    this.load();
  }

  protected load() {
    const s = this.weekStart();
    const e = new Date(s);
    e.setDate(s.getDate() + 7);
    this.api.list({ from: s.toISOString(), to: e.toISOString(), assignedToId: this.who() || null, includeCancelled: this.showCancelled() })
      .subscribe({ next: (a) => this.items.set(a), error: (err) => this.toast.error(errorMessage(err)) });
  }

  protected shift(days: number) {
    const d = new Date(this.weekStart());
    d.setDate(d.getDate() + days);
    this.weekStart.set(d);
    this.load();
  }

  protected goToday() {
    this.weekStart.set(this.monday(new Date()));
    this.load();
  }

  protected select(a: Appointment) {
    this.selected.set(a);
  }

  protected setStatus(a: Appointment, s: AppointmentStatus) {
    this.api.changeStatus(a.id, s).subscribe({
      next: () => {
        this.toast.success(`Agendamiento: ${APPOINTMENT_STATUS[s].label.toLowerCase()}.`);
        this.selected.set(null);
        this.load();
      },
      error: (e) => this.toast.error(errorMessage(e)),
    });
  }

  protected time(iso: string) {
    return formatTime(iso);
  }

  protected longDate(iso: string) {
    return new Date(iso).toLocaleString('es-CL', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  }

  protected mapsUrl(address: string) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
  }

  private monday(d: Date) {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const dow = (x.getDay() + 6) % 7;
    x.setDate(x.getDate() - dow);
    return x;
  }
}
