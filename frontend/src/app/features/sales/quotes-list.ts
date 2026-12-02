import { Component, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Subject, debounceTime } from 'rxjs';
import { AuthService, Perm, errorMessage } from '../../core/auth';
import { formatDate, relativeDay } from '../../core/format';
import { QuotesApi } from '../../core/sales-api';
import { JOB_STAGE, QUOTE_STATUS, clp } from '../../core/sales-format';
import { QuoteListItem, QuoteStatus } from '../../core/sales-models';
import { ToastService } from '../../core/toast';
import { Icon } from '../../shared/icon';
import { EmptyState } from '../../shared/ui';

@Component({
  selector: 'app-quotes-list',
  imports: [RouterLink, Icon, EmptyState],
  template: `
    <div class="page">
      <div class="page-header">
        <div>
          <h1>Cotizaciones</h1>
          <p class="subtitle">Cada cotización aprobada es un trabajo: se agenda, se registra rueda a rueda y se cierra con la factura.</p>
        </div>
        @if (canManage) {
          <div class="actions"><a class="btn btn-primary" routerLink="/ventas/cotizaciones/nueva"><app-icon name="plus" /> Nueva cotización</a></div>
        }
      </div>

      <div class="card">
        <div class="toolbar">
          <div class="segmented" role="tablist">
            @for (t of tabs; track t.label) {
              <button role="tab" [class.active]="status() === t.value" (click)="setStatus(t.value)">
                {{ t.label }}
                @if (t.value && counts()[t.value]) { <span class="count">{{ counts()[t.value] }}</span> }
              </button>
            }
          </div>
          <div class="spacer"></div>
          <div class="input-icon">
            <app-icon name="search" />
            <input class="input" placeholder="N°, cliente, título o factura" (input)="search$.next($any($event.target).value)" aria-label="Buscar" />
          </div>
        </div>

        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr><th>N°</th><th>Cliente</th><th>Estado</th><th class="num">Total</th><th class="hide-mobile">Ruedas</th>
                <th class="hide-mobile">Agenda / factura</th><th class="hide-mobile">Fecha</th></tr>
            </thead>
            <tbody>
              @for (q of quotes(); track q.id) {
                <tr class="clickable" (click)="router.navigate(['/ventas/cotizaciones', q.id])">
                  <td class="nowrap primary-cell">{{ q.code }}</td>
                  <td>
                    <div class="primary-cell">{{ q.clientName }}</div>
                    @if (q.title) { <div class="secondary">{{ q.title }}</div> }
                  </td>
                  <td>
                    @if (q.stage && q.stage !== 'Closed') { <span class="badge" [class]="JS[q.stage].badge" [title]="ST[q.status].label">{{ JS[q.stage].label }}</span> }
                    @else { <span class="badge" [class]="ST[q.status].badge">{{ ST[q.status].label }}</span> }
                    @if (q.batchCount) { <div class="xs muted mt-1" title="Entregas parciales registradas">{{ q.batchCount }} {{ q.batchCount === 1 ? 'avance' : 'avances' }}</div> }
                  </td>
                  <td class="num nowrap">{{ clp(q.total) }}</td>
                  <td class="hide-mobile">
                    @if (q.expectedWheels) {
                      <div class="progress" [title]="q.wheelsDone + ' de ' + q.expectedWheels"><span [style.width.%]="pct(q)"></span></div>
                      <span class="xs muted">{{ q.wheelsDone }} / {{ q.expectedWheels }}</span>
                    } @else { <span class="muted">—</span> }
                  </td>
                  <td class="hide-mobile small">
                    @if (q.invoiceNumber) { <span class="badge badge-success">Factura {{ q.invoiceNumber }}</span> }
                    @else if (q.nextAppointmentAt) { <span class="row"><app-icon name="calendar" [size]="13" /> {{ relativeDay(q.nextAppointmentAt) }}</span> }
                    @else { <span class="muted">—</span> }
                  </td>
                  <td class="hide-mobile secondary nowrap">{{ formatDate(q.issueDate) }}</td>
                </tr>
              } @empty {
                @if (!loading()) {
                  <tr><td colspan="7"><app-empty icon="note" title="No hay cotizaciones aquí" text="Crea una cotización para un cliente y envíala." /></td></tr>
                }
              }
              @if (loading() && quotes().length === 0) {
                @for (i of [1, 2, 3]; track i) { <tr><td colspan="7"><div class="skeleton" style="width: 50%"></div></td></tr> }
              }
            </tbody>
          </table>
        </div>
        <div class="pagination">
          <span>{{ total() }} cotización{{ total() === 1 ? '' : 'es' }}</span>
          @if (total() > pageSize) {
            <div class="row">
              <button class="btn btn-sm" [disabled]="page() === 1" (click)="go(page() - 1)"><app-icon name="chevron-left" /></button>
              <span>Página {{ page() }}</span>
              <button class="btn btn-sm" [disabled]="page() * pageSize >= total()" (click)="go(page() + 1)"><app-icon name="chevron-right" /></button>
            </div>
          }
        </div>
      </div>
    </div>
  `,
  styles: `
    .num { text-align: right; }
    .progress { width: 90px; height: 6px; border-radius: 999px; background: var(--neutral-bg); overflow: hidden; }
    .progress span { display: block; height: 100%; background: var(--success); border-radius: 999px; }
  `,
})
export class QuotesList {
  /** ?estado=InProgress preselects a tab (dashboard links). */
  readonly estado = input<string>();

  protected router = inject(Router);
  private api = inject(QuotesApi);
  private toast = inject(ToastService);
  protected canManage = inject(AuthService).can(Perm.QuotesManage);
  protected ST = QUOTE_STATUS;
  protected JS = JOB_STAGE;
  protected clp = clp;
  protected formatDate = formatDate;
  protected relativeDay = relativeDay;
  protected tabs: { label: string; value: QuoteStatus | 'Partial' | null }[] = [
    { label: 'Todas', value: null },
    { label: 'Borrador', value: 'Draft' },
    { label: 'Enviadas', value: 'Sent' },
    { label: 'Aprobadas', value: 'Approved' },
    { label: 'En curso', value: 'InProgress' },
    { label: 'Con saldo OC', value: 'Partial' },
    { label: 'Completadas', value: 'Completed' },
    { label: 'Rechazadas', value: 'Rejected' },
    { label: 'Anuladas', value: 'Cancelled' },
  ];

  protected quotes = signal<QuoteListItem[]>([]);
  protected counts = signal<Partial<Record<QuoteStatus | 'Partial', number>>>({});
  protected total = signal(0);
  protected loading = signal(true);
  protected status = signal<QuoteStatus | 'Partial' | null>(null);
  protected page = signal(1);
  protected pageSize = 25;
  private q = '';
  protected search$ = new Subject<string>();

  constructor() {
    this.search$.pipe(debounceTime(250)).subscribe((v) => {
      this.q = v;
      this.page.set(1);
      this.load();
    });
    queueMicrotask(() => {
      const e = this.estado();
      if (e && (e in QUOTE_STATUS || e === 'Partial')) this.status.set(e as QuoteStatus | 'Partial');
      this.load();
    });
  }

  protected pct(q: QuoteListItem) {
    return Math.min(100, Math.round((q.wheelsDone / q.expectedWheels) * 100));
  }

  protected setStatus(s: QuoteStatus | 'Partial' | null) {
    this.status.set(s);
    this.page.set(1);
    this.load();
  }

  protected go(p: number) {
    this.page.set(p);
    this.load();
  }

  private load() {
    this.loading.set(true);
    this.api.summary().subscribe((c) => this.counts.set(c));
    const st = this.status();
    this.api.list({ q: this.q, status: st === 'Partial' ? null : st, partial: st === 'Partial' || undefined, page: this.page(), pageSize: this.pageSize }).subscribe({
      next: (r) => {
        this.quotes.set(r.items);
        this.total.set(r.total);
        this.loading.set(false);
      },
      error: (e) => {
        this.loading.set(false);
        this.toast.error(errorMessage(e));
      },
    });
  }
}
