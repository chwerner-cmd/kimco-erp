import { HttpClient } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { UsersApi } from '../../core/api';
import { AuthService, Perm, errorMessage } from '../../core/auth';
import { ToastService } from '../../core/toast';
import { Icon } from '../../shared/icon';
import { Dialog } from '../../shared/ui';

interface WebBooking {
  id: string; code: string; status: 'Pending' | 'Confirmed' | 'Rejected' | 'Cancelled';
  service: 'Workshop' | 'TireDropOff' | 'FleetEvaluation'; isCompany: boolean;
  vehicleType: string; vehicleCount: number; tires: number; tireSize: string | null; plate: string | null;
  requestedStart: string | null; preferredDate: string | null; preferredWindow: string | null; durationMinutes: number;
  fullName: string; email: string | null; phone: string; company: string | null; companyTaxId: string | null;
  commune: string | null; notes: string | null; sourceDetail: string | null; createdAt: string;
  leadId: string | null; clientId: string | null; clientName: string | null; appointmentId: string | null; appointmentAt: string | null;
  reviewedBy: string | null; reviewedAt: string | null; reviewNote: string | null;
}

const SERVICE: Record<WebBooking['service'], string> = {
  Workshop: 'Instalación con vehículo',
  TireDropOff: 'Entrega de neumáticos',
  FleetEvaluation: 'Evaluación de flota',
};
const STATUS: Record<WebBooking['status'], { label: string; css: string }> = {
  Pending: { label: 'Pendiente', css: 'badge-warning' },
  Confirmed: { label: 'Confirmada', css: 'badge-success' },
  Rejected: { label: 'Rechazada', css: 'badge-danger' },
  Cancelled: { label: 'Cancelada', css: 'badge-danger' },
};
const WINDOW: Record<string, string> = { manana: 'mañana', tarde: 'tarde', cualquiera: 'cualquier horario' };

/** Time requests made on kimco.cl/agendar: confirm them (creates client + appointment) or reject them. */
@Component({
  selector: 'app-web-bookings-page',
  imports: [FormsModule, RouterLink, Icon, Dialog],
  template: `
    <div class="page wide">
      <div class="page-header">
        <div>
          <h1>Solicitudes web</h1>
          <p class="subtitle">Horas pedidas desde kimco.cl/agendar. Al confirmar se crea el cliente (si no existe) y la cita en la Agenda.</p>
        </div>
        <div class="actions">
          <select class="select" [ngModel]="status()" (ngModelChange)="status.set($event); load()" aria-label="Estado">
            <option value="pending">Pendientes</option>
            <option value="confirmed">Confirmadas</option>
            <option value="rejected">Rechazadas</option>
            <option value="all">Todas</option>
          </select>
          <button class="btn" (click)="load()"><app-icon name="refresh" /> Actualizar</button>
        </div>
      </div>

      <div class="card">
        @if (loading()) {
          <p class="muted pad">Cargando...</p>
        } @else if (!items().length) {
          <p class="muted pad">No hay solicitudes en este estado.</p>
        } @else {
          <div class="table-wrap">
            <table class="table">
              <thead><tr><th>Código</th><th>Cliente</th><th>Servicio</th><th>Vehículo</th><th>Cuándo</th><th>Estado</th><th></th></tr></thead>
              <tbody>
                @for (b of items(); track b.id) {
                  <tr>
                    <td><strong>{{ b.code }}</strong><div class="muted small">{{ date(b.createdAt) }}</div></td>
                    <td>
                      {{ b.fullName }}
                      @if (b.isCompany) { <div class="small"><app-icon name="building" /> {{ b.company }}{{ b.companyTaxId ? ' · ' + b.companyTaxId : '' }}</div> }
                      <div class="muted small">
                        <a [href]="'https://wa.me/' + digits(b.phone)" target="_blank" rel="noopener">{{ b.phone }}</a>
                        {{ b.email ? ' · ' + b.email : '' }}{{ b.commune ? ' · ' + b.commune : '' }}
                      </div>
                    </td>
                    <td>{{ service(b) }}</td>
                    <td>
                      {{ b.vehicleType }}{{ b.isCompany && b.vehicleCount > 1 ? ' × ' + b.vehicleCount : '' }} · {{ b.tires }} neum.
                      <div class="muted small">{{ b.tireSize }}{{ b.plate ? ' · ' + b.plate : '' }}</div>
                      @if (b.notes) { <div class="small notes">{{ b.notes }}</div> }
                    </td>
                    <td>
                      @if (b.requestedStart) { <strong>{{ date(b.requestedStart) }}</strong><div class="muted small">hora elegida · {{ b.durationMinutes }} min</div> }
                      @else { {{ b.preferredDate }} <div class="muted small">preferencia: {{ window(b.preferredWindow) }}</div> }
                      @if (b.appointmentAt) { <div class="small">Cita: {{ date(b.appointmentAt) }}</div> }
                    </td>
                    <td>
                      <span class="badge" [class]="statusCss(b)">{{ statusLabel(b) }}</span>
                      @if (b.reviewedBy) { <div class="muted small">{{ b.reviewedBy }}</div> }
                    </td>
                    <td class="row">
                      @if (b.status === 'Pending' && canManage) {
                        <button class="btn btn-sm btn-primary" (click)="openConfirm(b)"><app-icon name="check" /> Confirmar</button>
                        <button class="btn btn-sm" (click)="openReject(b)">Rechazar</button>
                      }
                      @if (b.leadId) { <a class="btn btn-sm" [routerLink]="['/crm/leads', b.leadId]">Lead</a> }
                      @if (b.clientId) { <a class="btn btn-sm" [routerLink]="['/crm/clients', b.clientId]">Cliente</a> }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </div>
    </div>

    <app-dialog [open]="!!confirming()" (closed)="confirming.set(null)" [title]="'Confirmar ' + (confirming()?.code ?? '')" subtitle="Se creará la cita en la Agenda y, si no eliges uno, un cliente nuevo con los datos de la solicitud." [width]="560">
      @if (confirming(); as b) {
        <div class="stack">
          <div class="field">
            <label for="wb-when">Fecha y hora</label>
            <input id="wb-when" class="input" type="datetime-local" [(ngModel)]="when" />
          </div>
          <div class="field">
            <label for="wb-dur">Duración (minutos)</label>
            <input id="wb-dur" class="input" type="number" min="5" [(ngModel)]="duration" />
          </div>
          <div class="field">
            <label for="wb-user">Responsable</label>
            <select id="wb-user" class="select" [(ngModel)]="assignedToId">
              <option value="">Sin asignar</option>
              @for (u of users(); track u.id) { <option [value]="u.id">{{ u.fullName }}</option> }
            </select>
          </div>
          <div class="field">
            <label for="wb-addr">Lugar (opcional)</label>
            <input id="wb-addr" class="input" [(ngModel)]="address" placeholder="Taller KIMCO o dirección del cliente" />
          </div>
          <div class="field">
            <label for="wb-note">Nota interna (opcional)</label>
            <textarea id="wb-note" class="textarea" [(ngModel)]="note"></textarea>
          </div>
          <p class="muted small">Luego avisa al cliente por WhatsApp: <a [href]="waConfirm(b)" target="_blank" rel="noopener">abrir mensaje de confirmación</a>.</p>
        </div>
      }
      <div dialog-footer>
        <button class="btn" (click)="confirming.set(null)">Cancelar</button>
        <button class="btn btn-primary" [disabled]="saving() || !when" (click)="confirm()">Confirmar y agendar</button>
      </div>
    </app-dialog>

    <app-dialog [open]="!!rejecting()" (closed)="rejecting.set(null)" [title]="'Rechazar ' + (rejecting()?.code ?? '')">
      <div class="field">
        <label for="wb-reason">Motivo (queda en el historial del lead)</label>
        <textarea id="wb-reason" class="textarea" [(ngModel)]="note"></textarea>
      </div>
      <div dialog-footer>
        <button class="btn" (click)="rejecting.set(null)">Cancelar</button>
        <button class="btn btn-danger" [disabled]="saving()" (click)="reject()">Rechazar</button>
      </div>
    </app-dialog>
  `,
  styles: `
    .pad { padding: 24px; }
    .small { font-size: 12px; }
    .notes { max-width: 260px; white-space: pre-line; color: var(--text-2); margin-top: 4px; }
    td.row { flex-wrap: wrap; }
  `,
})
export class WebBookingsPage {
  private http = inject(HttpClient);
  private toast = inject(ToastService);
  protected canManage = inject(AuthService).can(Perm.ScheduleManage);
  protected users = toSignal(inject(UsersApi).lookup(), { initialValue: [] });

  protected status = signal('pending');
  protected items = signal<WebBooking[]>([]);
  protected loading = signal(true);
  protected saving = signal(false);
  protected confirming = signal<WebBooking | null>(null);
  protected rejecting = signal<WebBooking | null>(null);
  protected when = '';
  protected duration = 60;
  protected assignedToId = '';
  protected address = '';
  protected note = '';

  constructor() { this.load(); }

  load() {
    this.loading.set(true);
    this.http.get<WebBooking[]>('/api/bookings', { params: { status: this.status() } }).subscribe({
      next: (r) => { this.items.set(r); this.loading.set(false); },
      error: (e) => { this.loading.set(false); this.toast.error(errorMessage(e)); },
    });
  }

  openConfirm(b: WebBooking) {
    const start = b.requestedStart ? new Date(b.requestedStart)
      : b.preferredDate ? new Date(`${b.preferredDate}T${b.preferredWindow === 'tarde' ? '15:00' : '10:00'}:00`) : null;
    this.when = start ? this.toLocalInput(start) : '';
    this.duration = b.durationMinutes;
    this.assignedToId = '';
    this.address = '';
    this.note = '';
    this.confirming.set(b);
  }
  openReject(b: WebBooking) { this.note = ''; this.rejecting.set(b); }

  confirm() {
    const b = this.confirming();
    if (!b || !this.when) return;
    this.saving.set(true);
    this.http.post(`/api/bookings/${b.id}/confirm`, {
      scheduledAt: new Date(this.when).toISOString(),
      durationMinutes: this.duration,
      clientId: null,
      assignedToId: this.assignedToId || null,
      address: this.address || null,
      note: this.note || null,
    }).subscribe({
      next: () => { this.saving.set(false); this.confirming.set(null); this.toast.success(`Solicitud ${b.code} confirmada y agendada.`); this.load(); },
      error: (e) => { this.saving.set(false); this.toast.error(errorMessage(e)); },
    });
  }

  reject() {
    const b = this.rejecting();
    if (!b) return;
    this.saving.set(true);
    this.http.post(`/api/bookings/${b.id}/reject`, { note: this.note || null }).subscribe({
      next: () => { this.saving.set(false); this.rejecting.set(null); this.toast.success(`Solicitud ${b.code} rechazada.`); this.load(); },
      error: (e) => { this.saving.set(false); this.toast.error(errorMessage(e)); },
    });
  }

  protected service = (b: WebBooking) => SERVICE[b.service] ?? b.service;
  protected statusLabel = (b: WebBooking) => STATUS[b.status]?.label ?? b.status;
  protected statusCss = (b: WebBooking) => 'badge ' + (STATUS[b.status]?.css ?? '');
  protected window = (w: string | null) => (w ? WINDOW[w] ?? w : 'cualquier horario');
  protected digits = (p: string) => p.replace(/\D/g, '');
  protected date(iso: string) {
    return new Date(iso).toLocaleString('es-CL', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  }
  protected waConfirm(b: WebBooking) {
    const when = this.when ? new Date(this.when).toLocaleString('es-CL', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '';
    const text = `Hola ${b.fullName.split(' ')[0]}, te escribimos de KIMCO. Tu hora (${b.code}) quedó confirmada para el ${when}.${this.address ? ` Lugar: ${this.address}.` : ''} ¡Te esperamos!`;
    return `https://wa.me/${this.digits(b.phone)}?text=${encodeURIComponent(text)}`;
  }
  private toLocalInput(d: Date) {
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  }
}
