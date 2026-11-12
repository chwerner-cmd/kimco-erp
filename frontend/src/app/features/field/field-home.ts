import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AuthService, errorMessage } from '../../core/auth';
import { daysFromToday, formatTime, relativeDay } from '../../core/format';
import { FieldApi } from '../../core/sales-api';
import { NgTemplateOutlet } from '@angular/common';
import { APPOINTMENT_STATUS, APPOINTMENT_TYPE, JOB_STAGE, QUOTE_STATUS } from '../../core/sales-format';
import { Appointment, FieldJob, FieldHome as Home } from '../../core/sales-models';
import { ToastService } from '../../core/toast';
import { Icon } from '../../shared/icon';
import { EmptyState } from '../../shared/ui';

/** Field app home: my appointments (overdue / today / next days) and the jobs with work pending. */
@Component({
  selector: 'app-field-home',
  imports: [RouterLink, NgTemplateOutlet, Icon, EmptyState],
  template: `
    <div class="wrap">
      <h1>Hola, {{ firstName() }}</h1>
      <p class="muted">{{ today }}</p>
      <div class="how">
        <span>Retiro o recepción</span> <app-icon name="chevron-right" [size]="12" /> <span>Taller</span>
        <app-icon name="chevron-right" [size]="12" /> <span>Entrega</span>. Cada paso se registra con el conteo de neumáticos y fotos.
        Al registrar un retiro o una entrega, tu tarea queda lista; el resto lo cierra la oficina.
      </div>

      @if (data(); as d) {
        @for (g of groups(); track g.key) {
          @if (g.items.length) {
            <h2 [class]="g.key">{{ g.title }} <span class="count">{{ g.items.length }}</span></h2>
            @for (a of g.items; track a.id) {
              <article class="card appt" [class.done]="a.status === 'Done'">
                <div class="appt-top">
                  <span class="type-icon" [class]="a.type"><app-icon [name]="AT[a.type].icon" [size]="20" /></span>
                  <div class="grow">
                    <div class="type">{{ AT[a.type].label }} · <strong>{{ when(a) }}</strong></div>
                    <div class="client">{{ a.clientName }}</div>
                    @if (a.quoteCode) { <div class="xs muted">{{ a.quoteCode }}</div> }
                  </div>
                  @if (a.status === 'Done') { <span class="badge badge-success">Hecho</span> }
                </div>
                @if (a.address) { <p class="addr"><app-icon name="map-pin" [size]="14" /> {{ a.address }}</p> }
                @if (a.expectedTires) { <p class="small muted">{{ a.expectedTires }} neumáticos esperados</p> }
                @if (a.notes) { <p class="small notes">{{ a.notes }}</p> }
                <div class="appt-actions">
                  @if (a.address) { <a class="btn" [href]="maps(a.address)" target="_blank" rel="noopener"><app-icon name="map-pin" /> Mapa</a> }
                  @if (a.contactPhone) { <a class="btn" [href]="'tel:' + a.contactPhone"><app-icon name="phone" /> Llamar</a> }
                  @if (a.status !== 'Done') {
                    @if (a.quoteId) {
                      <button class="btn btn-primary grow-btn" (click)="start(a)">Registrar {{ AT[a.type].label.toLowerCase() }}</button>
                    } @else {
                      <span class="xs muted">Sin cotización asociada: pide que la asocien en la agenda.</span>
                    }
                  }
                </div>
              </article>
            }
          }
        }
        @if (!d.appointments.length) {
          <div class="card"><app-empty icon="calendar-check" title="Sin agendamientos" text="No tienes retiros ni entregas en los próximos días." /></div>
        }

        @for (g of jobGroups(); track g.stage) {
          @if (g.items.length) {
            <h2>{{ g.title }} <span class="count">{{ g.items.length }}</span></h2>
            <p class="xs muted group-hint">{{ g.hint }}</p>
            @for (j of g.items; track j.id) {
              <ng-container *ngTemplateOutlet="jobCard; context: { $implicit: j }" />
            }
          }
        }

        <ng-template #jobCard let-j>
          <a class="card job" [routerLink]="['/terreno/trabajo', j.id]" [queryParams]="jobParams(j)">
            <div class="grow">
              <div class="row"><strong>{{ j.clientName }}</strong></div>
              <div class="xs muted">{{ j.code }}{{ j.title ? ' · ' + j.title : '' }}</div>
              @if (j.expectedWheels) {
                <div class="progress"><span [style.width.%]="pct(j.wheelsDone, j.expectedWheels)"></span></div>
                <div class="xs muted">{{ j.wheelsDone }} de {{ j.expectedWheels }} ruedas@if (j.tiresWithKimco > 0) { · {{ j.tiresWithKimco }} neumáticos con Kimco }</div>
              } @else {
                <div class="xs muted">{{ j.wheelsDone }} ruedas registradas@if (j.tiresWithKimco > 0) { · {{ j.tiresWithKimco }} neumáticos con Kimco }</div>
              }
            </div>
            <span class="badge" [class]="stageOf(j).badge">{{ stageOf(j).label }}</span>
            <app-icon name="chevron-right" />
          </a>
        </ng-template>
      } @else {
        <div class="card pad"><div class="skeleton" style="width: 60%"></div><div class="skeleton mt-3" style="width: 40%"></div></div>
      }
    </div>
  `,
  styles: `
    .wrap { padding: 16px; max-width: 640px; margin: 0 auto; }
    h1 { font-size: 22px; }
    h2 { font-size: 13px; text-transform: uppercase; letter-spacing: .06em; color: var(--text-3); margin: 22px 2px 8px; display: flex; gap: 6px; align-items: center; }
    h2.overdue { color: var(--danger); }
    h2.today { color: var(--brand-700); }
    .count { background: var(--border); color: var(--text-2); border-radius: 999px; padding: 0 7px; font-size: 11px; }
    .card { display: block; margin-bottom: 10px; }
    .pad { padding: 16px; }
    .appt { padding: 14px; }
    .appt.done { opacity: .7; }
    .appt-top { display: flex; gap: 12px; align-items: flex-start; }
    .type-icon { width: 42px; height: 42px; border-radius: 12px; display: grid; place-items: center; background: var(--brand-50); color: var(--brand-600); flex-shrink: 0; }
    .type-icon.Delivery { background: var(--info-bg); color: var(--info); }
    .type-icon.Pickup { background: var(--success-bg); color: var(--success); }
    .grow { flex: 1; min-width: 0; }
    .type { font-size: 13px; color: var(--text-2); }
    .client { font-size: 17px; font-weight: 600; }
    .addr { display: flex; gap: 6px; align-items: flex-start; margin-top: 10px; }
    .notes { background: var(--warning-bg); color: #713f12; padding: 8px 10px; border-radius: 8px; margin-top: 8px; white-space: pre-line; }
    .appt-actions { display: flex; gap: 8px; margin-top: 12px; flex-wrap: wrap; align-items: center; }
    .appt-actions .btn { height: 44px; font-size: 15px; }
    .grow-btn { flex: 1; }
    .job { display: flex; gap: 12px; align-items: center; padding: 14px; color: var(--text); text-decoration: none; }
    .group-hint { margin: -4px 2px 10px; }
    .how { margin-top: 12px; padding: 10px 12px; border-radius: 10px; background: var(--brand-50); color: var(--text-2); font-size: 13px; line-height: 1.6; }
    .how span { font-weight: 600; color: var(--brand-700); white-space: nowrap; }
    .how app-icon { vertical-align: middle; color: var(--brand-600); }
    .progress { height: 8px; border-radius: 999px; background: var(--neutral-bg); overflow: hidden; margin: 8px 0 4px; }
    .progress span { display: block; height: 100%; background: var(--success); }
  `,
})
export class FieldHome {
  private api = inject(FieldApi);
  private router = inject(Router);
  private toast = inject(ToastService);
  private auth = inject(AuthService);
  protected AT = APPOINTMENT_TYPE;
  protected AS = APPOINTMENT_STATUS;
  protected QS = QUOTE_STATUS;
  protected data = signal<Home | null>(null);
  protected firstName = computed(() => this.auth.user()?.fullName.split(' ')[0] ?? '');
  protected today = new Date().toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' });

  protected groups = computed(() => {
    const items = this.data()?.appointments ?? [];
    const open = (a: Appointment) => a.status === 'Scheduled' || a.status === 'Confirmed';
    return [
      { key: 'overdue', title: 'Atrasados', items: items.filter((a) => open(a) && daysFromToday(a.scheduledAt) < 0) },
      { key: 'today', title: 'Hoy', items: items.filter((a) => daysFromToday(a.scheduledAt) === 0) },
      { key: 'next', title: 'Próximos días', items: items.filter((a) => open(a) && daysFromToday(a.scheduledAt) > 0) },
    ];
  });

  protected stageOf = (j: FieldJob) => JOB_STAGE[j.stage ?? 'InWorkshop'];
  /** Jobs the field/workshop team can act on. "Por retirar" comes as appointments; "Por facturar" is the office's. */
  protected jobGroups = computed(() => {
    const jobs = this.data()?.activeJobs ?? [];
    return [
      { stage: 'AwaitingDropOff', title: 'Por recibir en taller', hint: 'El cliente trae los neumáticos. Al llegar, registra la recepción con conteo y fotos.' },
      { stage: 'InWorkshop', title: 'En taller', hint: 'Registra cada rueda trabajada con sus fotos. La oficina cierra el trabajo al terminar.' },
      { stage: 'ReadyToDeliver', title: 'Listos para entregar', hint: 'Registra la entrega (o el retiro del cliente en taller) con conteo y fotos.' },
    ].map((g) => ({ ...g, items: jobs.filter((j) => j.stage === g.stage) }));
  });

  /** Opening a job that is waiting for a hand-over goes straight to that form. */
  protected jobParams(j: FieldJob) {
    if (j.stage === 'AwaitingDropOff') return { tipo: 'ReceivedAtWorkshop', neumaticos: j.expectedWheels || null };
    if (j.stage === 'ReadyToDeliver')
      return { tipo: j.fulfillment === 'DropOff' ? 'CollectedAtWorkshop' : 'DeliveredToClient', neumaticos: j.tiresWithKimco };
    return {};
  }

  constructor() {
    this.api.home().subscribe({ next: (d) => this.data.set(d), error: (e) => this.toast.error(errorMessage(e)) });
  }

  protected when(a: Appointment) {
    return daysFromToday(a.scheduledAt) === 0 ? formatTime(a.scheduledAt) : relativeDay(a.scheduledAt) + ' ' + formatTime(a.scheduledAt);
  }

  protected pct(done: number, total: number) {
    return Math.min(100, Math.round((done / total) * 100));
  }

  protected maps(address: string) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
  }

  protected start(a: Appointment) {
    this.router.navigate(['/terreno/trabajo', a.quoteId], {
      queryParams: { cita: a.id, tipo: APPOINTMENT_TYPE[a.type].movement, neumaticos: a.expectedTires ?? undefined },
    });
  }
}
