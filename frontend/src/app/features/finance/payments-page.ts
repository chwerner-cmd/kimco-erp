import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Subject, debounceTime } from 'rxjs';
import { AuthService, Perm, errorMessage } from '../../core/auth';
import { formatDate } from '../../core/format';
import { PaymentsApi } from '../../core/sales-api';
import { clp } from '../../core/sales-format';
import { InvoiceListItem, PaymentsOverview } from '../../core/sales-models';
import { ToastService } from '../../core/toast';
import { Icon } from '../../shared/icon';
import { EmptyState } from '../../shared/ui';
import { INVOICE_STATUS, PaymentDialog } from './finance-shared';

type Filter = 'pending' | 'paid' | 'all';

/** Invoices issued for jobs and what has been collected: receivables, overdue and payments. */
@Component({
  selector: 'app-payments-page',
  imports: [RouterLink, Icon, EmptyState, PaymentDialog],
  template: `
    <div class="page">
      <div class="page-header">
        <div>
          <h1>Pagos</h1>
          <p class="subtitle">Facturas emitidas, saldos por cobrar y pagos recibidos.</p>
        </div>
        <div class="actions"><button class="btn" (click)="exportCsv()" [disabled]="!data()?.invoices?.length"><app-icon name="note" /> Exportar Excel (CSV)</button></div>
      </div>

      <div class="tiles">
        <div class="tile"><span class="muted xs">Por cobrar</span><strong>{{ clp(data()?.receivable ?? 0) }}</strong></div>
        <div class="tile" [class.alert-tile]="(data()?.overdueCount ?? 0) > 0">
          <span class="muted xs">Vencido</span><strong [class.text-danger]="(data()?.overdue ?? 0) > 0">{{ clp(data()?.overdue ?? 0) }}</strong>
          @if (data()?.overdueCount) { <span class="xs text-danger">{{ data()!.overdueCount }} {{ data()!.overdueCount === 1 ? 'factura vencida' : 'facturas vencidas' }}</span> }
        </div>
        <div class="tile"><span class="muted xs">Cobrado este mes</span><strong class="text-success">{{ clp(data()?.collectedThisMonth ?? 0) }}</strong></div>
      </div>

      <div class="card">
        <div class="toolbar">
          <div class="segmented" role="tablist">
            @for (f of filters; track f.value) {
              <button role="tab" [class.active]="filter() === f.value" (click)="setFilter(f.value)">{{ f.label }}</button>
            }
          </div>
          <div class="spacer"></div>
          <div class="input-icon">
            <app-icon name="search" />
            <input class="input" placeholder="N° factura, cliente o cotización" (input)="search$.next($any($event.target).value)" aria-label="Buscar" />
          </div>
        </div>
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>Factura</th>
                <th>Cliente</th>
                <th class="hide-mobile">Vencimiento</th>
                <th class="num hide-mobile">Monto</th>
                <th class="num hide-mobile">Pagado</th>
                <th class="num">Saldo</th>
                <th class="hide-mobile"></th>
              </tr>
            </thead>
            <tbody>
              @for (i of data()?.invoices ?? []; track i.id) {
                <tr>
                  <td>
                    <div class="row wrap"><strong class="nowrap">N° {{ i.number }}</strong><span class="badge" [class]="IS[i.status].badge">{{ IS[i.status].label }}</span>@if (i.batchNumber) { <span class="badge badge-violet">Avance {{ i.batchNumber }}</span> }</div>
                    <div class="secondary">{{ formatDate(i.date) }} · <a [routerLink]="['/ventas/cotizaciones', i.quoteId]" [queryParams]="{ tab: 'invoice' }">{{ i.quoteCode }}</a>
                      @if (i.fileUrl) { · <a [href]="i.fileUrl" target="_blank" rel="noopener">PDF</a> }</div>
                  </td>
                  <td><a class="primary-cell" [routerLink]="['/crm/clients', i.clientId]">{{ i.clientName }}</a>
                    <div class="secondary show-mobile">Vence {{ i.dueDate ? formatDate(i.dueDate) : '—' }}</div></td>
                  <td class="hide-mobile nowrap" [class.text-danger]="i.status === 'Overdue'">{{ i.dueDate ? formatDate(i.dueDate) : '—' }}
                    @if (i.status === 'Overdue') { <div class="xs">{{ daysLate(i) }}</div> }</td>
                  <td class="num nowrap hide-mobile">{{ clp(i.amount) }}</td>
                  <td class="num nowrap hide-mobile">{{ clp(i.paid) }}@if (i.lastPaymentAt) { <div class="secondary">{{ formatDate(i.lastPaymentAt) }}</div> }</td>
                  <td class="num nowrap strong">{{ clp(i.balance) }}
                    @if (i.balance > 0 && canPay) {
                      <div class="show-mobile mt-1"><button class="btn btn-sm btn-primary" (click)="pay(i)"><app-icon name="wallet" /> Pagar</button></div>
                    }
                  </td>
                  <td class="num hide-mobile">
                    @if (i.balance > 0 && canPay) {
                      <button class="btn btn-sm btn-primary nowrap" (click)="pay(i)"><app-icon name="wallet" /> Pagar</button>
                    }
                  </td>
                </tr>
              } @empty {
                <tr><td colspan="7">
                  @if (loading()) { <div class="skeleton" style="width: 50%"></div> }
                  @else {
                    <app-empty icon="wallet" [title]="filter() === 'pending' ? 'Nada por cobrar' : 'Sin facturas'"
                      text="Las facturas se registran en cada cotización, en la pestaña Facturas y pagos." />
                  }
                </td></tr>
              }
            </tbody>
            @if (data()?.invoices?.length) {
              <tfoot>
                <tr class="foot">
                  <td colspan="2">{{ data()!.invoices.length }} {{ data()!.invoices.length === 1 ? "factura" : "facturas" }}</td>
                  <td class="hide-mobile"></td>
                  <td class="num hide-mobile">{{ clp(sum().amount) }}</td>
                  <td class="num hide-mobile">{{ clp(sum().paid) }}</td>
                  <td class="num">{{ clp(sum().balance) }}</td>
                  <td class="hide-mobile"></td>
                </tr>
              </tfoot>
            }
          </table>
        </div>
      </div>
    </div>

    <app-payment-dialog (saved)="load()" />
  `,
  styles: `
    .tiles { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-bottom: 16px; }
    .tile { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-lg); padding: 14px 16px; display: flex; flex-direction: column; gap: 4px; }
    .tile strong { font-size: 22px; }
    .alert-tile { border-color: var(--danger); }
    .wrap { flex-wrap: wrap; row-gap: 2px; }
    .num { text-align: right; }
    .foot td { font-weight: 700; border-bottom: 0; border-top: 2px solid var(--border); }
    .show-mobile { display: none; }
    @media (max-width: 720px) {
      .tiles { grid-template-columns: 1fr 1fr; }
      .tiles .tile:first-child { grid-column: 1 / -1; }
      .show-mobile { display: block; }
      td.show-mobile { display: table-cell; }
    }
  `,
})
export class PaymentsPage {
  private api = inject(PaymentsApi);
  private toast = inject(ToastService);
  private auth = inject(AuthService);
  protected dialog = viewChild.required(PaymentDialog);

  protected clp = clp;
  protected formatDate = formatDate;
  protected IS = INVOICE_STATUS;
  protected canPay = this.auth.can(Perm.PaymentsManage);
  protected filters: { value: Filter; label: string }[] = [
    { value: 'pending', label: 'Por cobrar' },
    { value: 'paid', label: 'Pagadas' },
    { value: 'all', label: 'Todas' },
  ];

  protected data = signal<PaymentsOverview | null>(null);
  protected loading = signal(true);
  protected filter = signal<Filter>('pending');
  protected search$ = new Subject<string>();
  private q = '';
  protected sum = computed(() => (this.data()?.invoices ?? []).reduce(
    (t, i) => ({ amount: t.amount + i.amount, paid: t.paid + i.paid, balance: t.balance + i.balance }), { amount: 0, paid: 0, balance: 0 }));

  constructor() {
    this.search$.pipe(debounceTime(250)).subscribe((v) => {
      this.q = v;
      this.load();
    });
    this.load();
  }

  protected setFilter(f: Filter) {
    this.filter.set(f);
    this.load();
  }

  protected load() {
    this.loading.set(true);
    this.api.overview(this.filter(), this.q.trim()).subscribe({
      next: (d) => {
        this.data.set(d);
        this.loading.set(false);
      },
      error: (e) => {
        this.loading.set(false);
        this.toast.error(errorMessage(e));
      },
    });
  }

  protected pay(i: InvoiceListItem) {
    this.dialog().open({ id: i.id, number: i.number, balance: i.balance, clientName: i.clientName });
  }

  protected daysLate(i: InvoiceListItem) {
    if (!i.dueDate) return '';
    const days = Math.floor((Date.now() - new Date(i.dueDate.slice(0, 10) + 'T23:59:59').getTime()) / 86_400_000) + 1;
    return days === 1 ? '1 día de atraso' : `${days} días de atraso`;
  }

  /** CSV with ";" and BOM so Excel in Spanish opens it correctly. */
  protected exportCsv() {
    const head = ['Factura', 'Fecha', 'Vencimiento', 'Cliente', 'Cotización', 'Monto', 'Pagado', 'Saldo', 'Estado', 'Último pago'];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const d = (s: string | null) => (s ? new Date(s).toLocaleDateString('es-CL') : '');
    const lines = (this.data()?.invoices ?? []).map((i) => [i.number, d(i.date), d(i.dueDate), i.clientName, i.quoteCode, i.amount, i.paid, i.balance,
      INVOICE_STATUS[i.status].label, d(i.lastPaymentAt)].map(esc).join(';'));
    const blob = new Blob(['﻿' + [head.map(esc).join(';'), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `pagos-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }
}
