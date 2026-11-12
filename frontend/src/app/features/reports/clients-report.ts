import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { errorMessage } from '../../core/auth';
import { formatDate } from '../../core/format';
import { ReportsApi } from '../../core/sales-api';
import { clp } from '../../core/sales-format';
import { ClientReportRow } from '../../core/sales-models';
import { ToastService } from '../../core/toast';
import { Icon } from '../../shared/icon';
import { EmptyState } from '../../shared/ui';

type SortKey = 'clientName' | 'quotes' | 'approvedAmount' | 'invoicedAmount' | 'wheelsDone' | 'lastWorkAt';

/** How much we've done per client: wheels worked, quoted and invoiced amounts. */
@Component({
  selector: 'app-clients-report',
  imports: [FormsModule, RouterLink, Icon, EmptyState],
  template: `
    <div class="page">
      <div class="page-header">
        <div>
          <h1>Trabajo por cliente</h1>
          <p class="subtitle">Ruedas trabajadas, montos aprobados y facturados por cliente.</p>
        </div>
        <div class="actions"><button class="btn" (click)="exportCsv()" [disabled]="!rows().length"><app-icon name="note" /> Exportar Excel (CSV)</button></div>
      </div>

      <div class="tiles">
        <div class="tile"><span class="muted xs">Ruedas trabajadas</span><strong>{{ totals().wheels }}</strong></div>
        <div class="tile"><span class="muted xs">Aprobado (con IVA)</span><strong>{{ clp(totals().approved) }}</strong></div>
        <div class="tile"><span class="muted xs">Facturado</span><strong>{{ clp(totals().invoiced) }}</strong></div>
        <div class="tile"><span class="muted xs">Clientes con trabajo</span><strong>{{ rows().length }}</strong></div>
      </div>

      <div class="card">
        <div class="toolbar">
          <div class="segmented">
            @for (p of periods; track p.key) {
              <button [class.active]="period() === p.key" (click)="setPeriod(p.key)">{{ p.label }}</button>
            }
          </div>
          @if (period() === 'custom') {
            <input type="date" class="input date" [(ngModel)]="from" (change)="load()" aria-label="Desde" />
            <input type="date" class="input date" [(ngModel)]="to" (change)="load()" aria-label="Hasta" />
          }
        </div>
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th><button class="sort" (click)="sortBy('clientName')">Cliente {{ arrow('clientName') }}</button></th>
                <th class="num"><button class="sort" (click)="sortBy('quotes')">Cotizaciones {{ arrow('quotes') }}</button></th>
                <th class="num"><button class="sort" (click)="sortBy('approvedAmount')">Aprobado {{ arrow('approvedAmount') }}</button></th>
                <th class="num"><button class="sort" (click)="sortBy('invoicedAmount')">Facturado {{ arrow('invoicedAmount') }}</button></th>
                <th class="num"><button class="sort" (click)="sortBy('wheelsDone')">Ruedas {{ arrow('wheelsDone') }}</button></th>
                <th class="num hide-mobile">Vehículos</th>
                <th class="hide-mobile"><button class="sort" (click)="sortBy('lastWorkAt')">Último trabajo {{ arrow('lastWorkAt') }}</button></th>
              </tr>
            </thead>
            <tbody>
              @for (r of sorted(); track r.clientId) {
                <tr>
                  <td><a class="primary-cell" [routerLink]="['/crm/clients', r.clientId]" [queryParams]="{ tab: 'work' }">{{ r.clientName }}</a>
                    @if (r.taxId) { <div class="secondary">{{ r.taxId }}</div> }</td>
                  <td class="num">{{ r.approvedQuotes }} <span class="secondary">/ {{ r.quotes }}</span></td>
                  <td class="num nowrap">{{ clp(r.approvedAmount) }}</td>
                  <td class="num nowrap strong">{{ clp(r.invoicedAmount) }}</td>
                  <td class="num strong">{{ r.wheelsDone }}</td>
                  <td class="num hide-mobile">{{ r.vehicles }}</td>
                  <td class="hide-mobile secondary">{{ formatDate(r.lastWorkAt) }}</td>
                </tr>
              } @empty {
                <tr><td colspan="7"><app-empty icon="chart" title="Sin datos en el período" text="Aparecerán clientes con cotizaciones o ruedas trabajadas." /></td></tr>
              }
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `,
  styles: `
    .tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 16px; }
    .tile { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-lg); padding: 14px 16px; display: flex; flex-direction: column; gap: 4px; }
    .tile strong { font-size: 22px; }
    .num { text-align: right; }
    .sort { border: 0; background: none; font: inherit; color: inherit; text-transform: inherit; letter-spacing: inherit; cursor: pointer; padding: 0; }
    .date { width: auto; }
    @media (max-width: 720px) { .tiles { grid-template-columns: 1fr 1fr; } }
  `,
})
export class ClientsReport {
  private api = inject(ReportsApi);
  private toast = inject(ToastService);
  protected clp = clp;
  protected formatDate = formatDate;
  protected periods = [
    { key: 'all', label: 'Todo' },
    { key: 'year', label: 'Este año' },
    { key: 'month', label: 'Este mes' },
    { key: 'custom', label: 'Rango' },
  ];

  protected rows = signal<ClientReportRow[]>([]);
  protected period = signal('year');
  protected sort = signal<{ key: SortKey; dir: 1 | -1 }>({ key: 'invoicedAmount', dir: -1 });
  protected from = '';
  protected to = '';

  protected totals = computed(() => this.rows().reduce(
    (t, r) => ({ wheels: t.wheels + r.wheelsDone, approved: t.approved + r.approvedAmount, invoiced: t.invoiced + r.invoicedAmount }),
    { wheels: 0, approved: 0, invoiced: 0 }));
  protected sorted = computed(() => {
    const { key, dir } = this.sort();
    return [...this.rows()].sort((a, b) => {
      const x = a[key] ?? '';
      const y = b[key] ?? '';
      return (x < y ? -1 : x > y ? 1 : 0) * dir;
    });
  });

  constructor() {
    this.load();
  }

  protected setPeriod(p: string) {
    this.period.set(p);
    if (p !== 'custom') this.load();
  }

  protected sortBy(key: SortKey) {
    const s = this.sort();
    this.sort.set({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : key === 'clientName' ? 1 : -1 });
  }

  protected arrow(key: SortKey) {
    const s = this.sort();
    return s.key === key ? (s.dir === 1 ? '↑' : '↓') : '';
  }

  protected load() {
    const now = new Date();
    let from: string | null = null;
    let to: string | null = null;
    if (this.period() === 'year') from = new Date(now.getFullYear(), 0, 1).toISOString();
    if (this.period() === 'month') from = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    if (this.period() === 'custom') {
      from = this.from ? new Date(this.from + 'T00:00:00').toISOString() : null;
      to = this.to ? new Date(this.to + 'T23:59:59').toISOString() : null;
    }
    this.api.clients({ from, to }).subscribe({ next: (r) => this.rows.set(r), error: (e) => this.toast.error(errorMessage(e)) });
  }

  /** CSV with ";" and BOM so Excel in Spanish opens it correctly. */
  protected exportCsv() {
    const head = ['Cliente', 'RUT', 'Cotizaciones', 'Aprobadas', 'Monto aprobado', 'Monto facturado', 'Ruedas', 'Vehículos', 'Último trabajo'];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = this.sorted().map((r) => [r.clientName, r.taxId, r.quotes, r.approvedQuotes, r.approvedAmount, r.invoicedAmount, r.wheelsDone, r.vehicles,
      r.lastWorkAt ? new Date(r.lastWorkAt).toLocaleDateString('es-CL') : ''].map(esc).join(';'));
    const blob = new Blob(['﻿' + [head.map(esc).join(';'), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `trabajo-por-cliente-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }
}
