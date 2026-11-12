import { toSignal } from '@angular/core/rxjs-interop';
import { Component, effect, inject, input, signal } from '@angular/core';
import { formatDate } from '../../core/format';
import { QuotesApi } from '../../core/sales-api';
import { PRODUCT_UNIT, clp, num } from '../../core/sales-format';
import { QuoteDetail } from '../../core/sales-models';
import { Brand } from '../../shared/brand';
import { CompanyApi, companyContact } from '../../core/company';
import { SupplierData } from './supplier-data';

/**
 * Printable quote (opens outside the app shell). The browser's "Guardar como PDF" produces the file to send.
 * Company data is fixed here; move it to settings when there's a settings module.
 */
@Component({
  selector: 'app-quote-print',
  imports: [Brand, SupplierData],
  template: `
    <div class="toolbar no-print">
      <button class="btn btn-primary" (click)="print()">Imprimir / Guardar PDF</button>
      <span class="muted small">En el diálogo de impresión elige «Guardar como PDF» para enviarla por correo.</span>
    </div>
    @if (q(); as q) {
      <article class="sheet">
        <header class="head">
          <div class="brand">
            <app-brand [height]="58" [tagline]="true" />
            @if (company(); as c) { <div class="muted small contact">{{ contact(c) }}</div> }
          </div>
          <div class="doc">
            <div class="doc-title">COTIZACIÓN</div>
            <div class="doc-number">{{ q.code }}</div>
            <div class="small">Fecha: {{ formatDate(q.issueDate) }}</div>
            @if (q.validUntil) { <div class="small">Válida hasta: {{ formatDate(q.validUntil) }}</div> }
          </div>
        </header>

        <section class="client">
          <div>
            <div class="label">Cliente</div>
            <div class="strong">{{ q.client.name }}</div>
            @if (q.client.taxId) { <div>RUT {{ q.client.taxId }}</div> }
            @if (q.client.address) { <div>{{ q.client.address }}{{ q.client.city ? ', ' + q.client.city : '' }}</div> }
          </div>
          @if (q.contact; as k) {
            <div>
              <div class="label">Atención</div>
              <div class="strong">{{ k.fullName }}</div>
              @if (k.position) { <div>{{ k.position }}</div> }
              @if (k.email) { <div>{{ k.email }}</div> }
              @if (k.phone) { <div>{{ k.phone }}</div> }
            </div>
          }
          @if (q.owner) {
            <div>
              <div class="label">Ejecutivo</div>
              <div class="strong">{{ q.owner.fullName }}</div>
            </div>
          }
        </section>

        @if (q.title) { <h2 class="title">{{ q.title }}</h2> }

        <table class="lines">
          <thead><tr><th class="c">#</th><th>Descripción</th><th class="r">Cantidad</th><th class="r">Precio unit.</th><th class="r">Desc.</th><th class="r">Total</th></tr></thead>
          <tbody>
            @for (l of q.lines; track l.id; let i = $index) {
              <tr>
                <td class="c">{{ i + 1 }}</td>
                <td>{{ l.description }}</td>
                <td class="r">{{ num(l.quantity) }} {{ UNIT[l.unit!].short }}</td>
                <td class="r">{{ clp(l.unitPrice) }}</td>
                <td class="r">{{ l.discountPercent ? l.discountPercent + '%' : '' }}</td>
                <td class="r">{{ clp(l.lineTotal) }}</td>
              </tr>
            }
          </tbody>
        </table>

        <div class="totals">
          <div><span>Subtotal neto</span><span>{{ clp(q.subtotal) }}</span></div>
          <div><span>IVA {{ q.taxRate * 100 }}%</span><span>{{ clp(q.tax) }}</span></div>
          <div class="grand"><span>Total</span><span>{{ clp(q.total) }}</span></div>
        </div>

        @if (q.notes) { <section class="block"><div class="label">Observaciones</div><p>{{ q.notes }}</p></section> }
        @if (q.terms) { <section class="block"><div class="label">Condiciones comerciales</div><p>{{ q.terms }}</p></section> }

        @if (company(); as c) { @if (c.showOnQuotes) { <app-supplier-data [company]="c" /> } }

        <footer class="foot">
          <div class="sign"><div class="line"></div>Aceptación cliente (nombre, firma y fecha)</div>
          <div class="muted small">Documento generado por KIMCO ERP</div>
        </footer>
      </article>
    } @else {
      <p class="sheet muted">Cargando…</p>
    }
  `,
  styles: `
    :host { display: block; background: #e9edf3; min-height: 100vh; padding: 16px; color: #111827; }
    .toolbar { max-width: 210mm; margin: 0 auto 12px; display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
    .sheet { max-width: 210mm; margin: 0 auto; background: #fff; padding: 18mm 16mm; box-shadow: 0 4px 24px rgba(0,0,0,.12); font-size: 12.5px; line-height: 1.45; }
    .head { display: flex; justify-content: space-between; gap: 16px; border-bottom: 3px solid #f26b0f; padding-bottom: 14px; }
    .brand { display: flex; flex-direction: column; gap: 8px; }
    .doc { text-align: right; }
    .doc-title { font-size: 12px; letter-spacing: .14em; color: #64748b; font-weight: 700; }
    .doc-number { font-size: 22px; font-weight: 800; color: #c2410c; }
    .client { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; margin: 18px 0; }
    .label { font-size: 10.5px; text-transform: uppercase; letter-spacing: .08em; color: #64748b; font-weight: 700; margin-bottom: 2px; }
    .strong { font-weight: 700; }
    .title { font-size: 15px; margin: 0 0 10px; }
    .lines { width: 100%; border-collapse: collapse; }
    .lines th { background: #f1f5f9; text-align: left; padding: 8px; font-size: 11px; text-transform: uppercase; letter-spacing: .04em; color: #475569; }
    .lines td { padding: 8px; border-bottom: 1px solid #e5e7eb; vertical-align: top; }
    .r { text-align: right; white-space: nowrap; } .c { text-align: center; width: 28px; }
    .totals { margin: 12px 0 0 auto; width: 260px; }
    .totals div { display: flex; justify-content: space-between; padding: 4px 8px; }
    .totals .grand { background: #111113; color: #fff; border-left: 4px solid #f26b0f; font-weight: 800; font-size: 15px; border-radius: 6px; margin-top: 4px; padding: 8px; }
    .block { margin-top: 18px; }
    .block p { white-space: pre-line; margin: 2px 0 0; }
    .foot { margin-top: 48px; display: flex; justify-content: space-between; align-items: flex-end; }
    .sign { width: 260px; text-align: center; font-size: 11px; color: #475569; }
    .sign .line { border-top: 1px solid #94a3b8; margin-bottom: 4px; }
    .muted { color: #64748b; } .small { font-size: 11.5px; }
    @media print {
      :host { background: #fff; padding: 0; }
      .no-print { display: none !important; }
      .sheet { box-shadow: none; padding: 0; max-width: none; }
      @page { size: A4; margin: 14mm; }
    }
    @media (max-width: 720px) { .client { grid-template-columns: 1fr; } .sheet { padding: 16px; } }
  `,
})
export class QuotePrint {
  readonly id = input.required<string>();
  private api = inject(QuotesApi);
  protected q = signal<QuoteDetail | null>(null);
  protected UNIT = PRODUCT_UNIT;
  protected clp = clp;
  protected num = num;
  protected formatDate = formatDate;
  protected company = toSignal(inject(CompanyApi).get(), { initialValue: null });
  protected contact = companyContact;

  constructor() {
    effect(() => this.api.get(this.id()).subscribe((q) => {
      this.q.set(q);
      document.title = `${q.code} - ${q.client.tradeName || q.client.name}`;
    }));
  }

  protected print() {
    window.print();
  }
}
