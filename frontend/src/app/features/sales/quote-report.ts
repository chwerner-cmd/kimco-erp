import { toSignal } from '@angular/core/rxjs-interop';
import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { forkJoin } from 'rxjs';
import { formatDate, formatDateTime } from '../../core/format';
import { QuotesApi, WorkApi } from '../../core/sales-api';
import { MOVEMENT_TYPE, PRODUCT_UNIT, clp, num } from '../../core/sales-format';
import { JobWork, QuoteDetail, WheelRecord } from '../../core/sales-models';
import { Brand } from '../../shared/brand';
import { CompanyApi, companyContact } from '../../core/company';
import { SupplierData } from './supplier-data';

interface VehicleGroup {
  plate: string;
  description: string;
  wheels: WheelRecord[];
}

/**
 * Final work report for the client (opens outside the app shell, like the printable quote): what was done,
 * wheel by wheel with photos, the tire hand-overs and the materials used. "Guardar como PDF" produces the file.
 */
@Component({
  selector: 'app-quote-report',
  imports: [Brand, SupplierData, FormsModule],
  template: `
    <div class="toolbar no-print">
      <button class="btn btn-primary" (click)="print()">Descargar PDF</button>
      <label class="opt"><input type="checkbox" [(ngModel)]="showPhotos" /> Fotos</label>
      <label class="opt"><input type="checkbox" [(ngModel)]="showPrices" /> Valores</label>
      <label class="opt"><input type="checkbox" [(ngModel)]="showNotes" /> Observaciones del taller</label>
      <span class="muted small">En el diálogo de impresión elige «Guardar como PDF».</span>
    </div>
    @if (data(); as d) {
      @let q = d.q;
      <article class="sheet">
        <header class="head">
          <div class="brand">
            <app-brand [height]="58" [tagline]="true" />
            @if (company(); as c) { <div class="muted small contact">{{ contact(c) }}</div> }
          </div>
          <div class="doc">
            <div class="doc-title">{{ batch() ? 'INFORME DE AVANCE' : 'REPORTE DE TRABAJO' }}</div>
            <div class="doc-number">{{ q.code }}@if (batch(); as b) { · Avance N° {{ b.number }} }</div>
            <div class="small">Fecha: {{ formatDate(reportDate()) }}</div>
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
            </div>
          }
          <div>
            <div class="label">Referencias</div>
            <div>Cotización {{ q.code }}</div>
            @if (q.acceptance?.docNumber) { <div>{{ q.acceptance!.docType }} N° {{ q.acceptance!.docNumber }}</div> }
            @if (batch(); as b) {
              @if (b.invoiceNumber) { <div>Factura N° {{ b.invoiceNumber }}</div> }
            } @else if (q.invoices.length) { <div>{{ q.invoices.length > 1 ? 'Facturas' : 'Factura' }} N° {{ invoiceNumbers() }}</div> }
          </div>
        </section>

        @if (q.title) { <h2 class="title">{{ q.title }}</h2> }

        <section class="summary">
          <div><span class="label">Ruedas trabajadas</span><strong>{{ batch() ? groups().reduce(sumWheels, 0) : d.w.wheelsDone }}</strong></div>
          @if (batch(); as b) { <div><span class="label">Neumáticos del avance</span><strong>{{ b.wheels }}</strong></div> }
          @if (received()) { <div><span class="label">Neumáticos recibidos</span><strong>{{ received() }}</strong></div> }
          @if (delivered()) { <div><span class="label">Neumáticos devueltos</span><strong>{{ delivered() }}</strong></div> }
          @if (batch(); as b) { <div><span class="label">Fecha del avance</span><strong>{{ formatDate(b.doneAt) }}</strong></div> }
          @else if (q.workClose) { <div><span class="label">Término del trabajo</span><strong>{{ formatDate(q.workClose.doneAt) }}</strong></div> }
        </section>

        <h3>{{ batch() ? 'Trabajos de este avance' : 'Trabajos realizados' }}</h3>
        @if (batch(); as b) {
          <table class="lines">
            <thead><tr><th class="c">#</th><th>Descripción</th><th class="r">Cantidad</th>@if (showPrices) { <th class="r">Total</th> }</tr></thead>
            <tbody>
              @for (l of b.lines; track l.quoteLineId; let i = $index) {
                <tr>
                  <td class="c">{{ i + 1 }}</td>
                  <td>{{ l.description }}</td>
                  <td class="r">{{ num(l.quantity) }} {{ unitOf(l.quoteLineId) }}</td>
                  @if (showPrices) { <td class="r">{{ clp(l.lineTotal) }}</td> }
                </tr>
              }
            </tbody>
          </table>
          @if (showPrices) {
            <div class="totals">
              <div><span>Subtotal neto</span><span>{{ clp(b.subtotal) }}</span></div>
              <div><span>IVA {{ q.taxRate * 100 }}%</span><span>{{ clp(b.tax) }}</span></div>
              <div class="grand"><span>Total avance</span><span>{{ clp(b.total) }}</span></div>
            </div>
          }
          @if (b.materials.length) {
            <h3>Materiales utilizados</h3>
            <table class="lines">
              <thead><tr><th>Material</th><th class="r">Cantidad</th></tr></thead>
              <tbody>
                @for (m of b.materials; track $index) {
                  <tr><td>{{ m.description }}</td><td class="r">{{ num(m.quantity) }} {{ m.unit }}</td></tr>
                }
              </tbody>
            </table>
          }
          @if (showNotes && b.notes) {
            <section class="block"><div class="label">Observaciones del taller</div><p>{{ b.notes }}</p></section>
          }
        } @else {
        <table class="lines">
          <thead><tr><th class="c">#</th><th>Descripción</th><th class="r">Cantidad</th>@if (showPrices) { <th class="r">Total</th> }</tr></thead>
          <tbody>
            @for (l of q.lines; track l.id; let i = $index) {
              <tr>
                <td class="c">{{ i + 1 }}</td>
                <td>{{ l.description }}</td>
                <td class="r">{{ num(l.finalQuantity ?? l.quantity) }} {{ UNIT[l.unit!].short }}</td>
                @if (showPrices) { <td class="r">{{ clp(l.finalLineTotal ?? l.lineTotal) }}</td> }
              </tr>
            }
          </tbody>
        </table>
        @if (showPrices) {
          <div class="totals">
            <div><span>Subtotal neto</span><span>{{ clp(q.workClose?.finalSubtotal ?? q.subtotal) }}</span></div>
            <div><span>IVA {{ q.taxRate * 100 }}%</span><span>{{ clp(q.workClose?.finalTax ?? q.tax) }}</span></div>
            <div class="grand"><span>Total</span><span>{{ clp(q.workClose?.finalTotal ?? q.total) }}</span></div>
          </div>
        }

        @if (q.workClose?.materials?.length) {
          <h3>Materiales utilizados</h3>
          <table class="lines">
            <thead><tr><th>Material</th><th class="r">Cantidad</th></tr></thead>
            <tbody>
              @for (m of q.workClose!.materials; track $index) {
                <tr><td>{{ m.description }}</td><td class="r">{{ num(m.quantity) }} {{ m.unit }}</td></tr>
              }
            </tbody>
          </table>
        }

        @if (showNotes && q.workClose?.notes) {
          <section class="block"><div class="label">Observaciones del taller</div><p>{{ q.workClose!.notes }}</p></section>
        }

        @if (q.batches.length) {
          <h3>Entregas parciales (avances)</h3>
          <table class="lines">
            <thead><tr><th class="c">N°</th><th>Fecha</th><th class="r">Neumáticos</th><th>Factura</th>@if (showPrices) { <th class="r">Total</th> }</tr></thead>
            <tbody>
              @for (b of q.batches; track b.id) {
                <tr>
                  <td class="c">{{ b.number }}</td>
                  <td>{{ formatDate(b.doneAt) }}</td>
                  <td class="r">{{ b.wheels }}</td>
                  <td>{{ b.invoiceNumber ? 'N° ' + b.invoiceNumber : '—' }}</td>
                  @if (showPrices) { <td class="r">{{ clp(b.total) }}</td> }
                </tr>
              }
            </tbody>
          </table>
        }
        }

        @if (groups().length) {
          <h3>Detalle por rueda</h3>
          @for (g of groups(); track g.plate) {
            <section class="vehicle">
              <div class="vehicle-head"><strong>{{ g.plate }}</strong>@if (g.description) { <span class="muted"> · {{ g.description }}</span> }<span class="muted"> · {{ g.wheels.length }} rueda{{ g.wheels.length === 1 ? '' : 's' }}</span></div>
              @for (w of g.wheels; track w.id) {
                <div class="wheel">
                  <div class="wheel-data">
                    <strong>{{ w.position || 'Rueda' }}</strong>
                    <span>{{ join(w.tireBrand, w.tireSize) || 'Neumático sin datos' }}@if (w.serial) { · DOT {{ w.serial }} }</span>
                    @if (w.productName) { <span>{{ w.productName }}@if (w.productQuantity) { · {{ num(w.productQuantity) }} }</span> }
                    <span class="muted">{{ formatDateTime(w.workedAt) }}</span>
                    @if (w.notes) { <span class="muted">{{ w.notes }}</span> }
                  </div>
                  @if (showPhotos && w.photos.length) { <div class="photos">@for (p of w.photos; track p.id) { <img [src]="p.url" [alt]="p.fileName" /> }</div> }
                </div>
              }
            </section>
          }
        }

        @if (d.w.movements.length) {
          <h3>Retiro y entrega de neumáticos</h3>
          @for (m of d.w.movements; track m.id) {
            <div class="wheel">
              <div class="wheel-data">
                <strong>{{ MT[m.type].label }} · {{ m.tireCount }} neumático{{ m.tireCount === 1 ? '' : 's' }}</strong>
                <span class="muted">{{ formatDateTime(m.occurredAt) }}@if (m.location) { · {{ m.location }} }</span>
                @if (m.counterpartName) { <span>{{ MT[m.type].direction === 'out' ? 'Recibió' : 'Entregó' }}: {{ m.counterpartName }}@if (m.counterpartId) { ({{ m.counterpartId }}) }</span> }
              </div>
              @if (showPhotos && m.photos.length) { <div class="photos">@for (p of m.photos; track p.id) { <img [src]="p.url" [alt]="p.fileName" /> }</div> }
            </div>
          }
        }

        @if (company(); as c) { @if (c.showOnQuotes) { <app-supplier-data [company]="c" /> } }

        <footer class="foot">
          <div class="sign"><div class="line"></div>Recibí conforme (nombre, firma y fecha)</div>
          <div class="muted small">Documento generado por KIMCO ERP</div>
        </footer>
      </article>
    } @else {
      <p class="sheet muted">Cargando…</p>
    }
  `,
  styles: `
    :host { display: block; background: #e9edf3; min-height: 100vh; padding: 16px; color: #111827; }
    .toolbar { max-width: 210mm; margin: 0 auto 12px; display: flex; gap: 14px; align-items: center; flex-wrap: wrap; }
    .opt { display: inline-flex; gap: 6px; align-items: center; font-size: 14px; cursor: pointer; }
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
    h3 { font-size: 13px; margin: 22px 0 8px; padding-bottom: 4px; border-bottom: 1px solid #e5e7eb; text-transform: uppercase; letter-spacing: .06em; color: #334155; }
    .summary { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; }
    .summary div { background: #f8fafc; border-left: 3px solid #f26b0f; border-radius: 6px; padding: 8px 10px; display: flex; flex-direction: column; }
    .summary strong { font-size: 18px; }
    .lines { width: 100%; border-collapse: collapse; }
    .lines th { background: #f1f5f9; text-align: left; padding: 8px; font-size: 11px; text-transform: uppercase; letter-spacing: .04em; color: #475569; }
    .lines td { padding: 8px; border-bottom: 1px solid #e5e7eb; vertical-align: top; }
    .r { text-align: right; white-space: nowrap; } .c { text-align: center; width: 28px; }
    .totals { margin: 12px 0 0 auto; width: 260px; }
    .totals div { display: flex; justify-content: space-between; padding: 4px 8px; }
    .totals .grand { background: #111113; color: #fff; border-left: 4px solid #f26b0f; font-weight: 800; font-size: 15px; border-radius: 6px; margin-top: 4px; padding: 8px; }
    .block { margin-top: 18px; }
    .block p { white-space: pre-line; margin: 2px 0 0; }
    .vehicle { margin-bottom: 14px; }
    .vehicle-head { background: #f1f5f9; padding: 6px 10px; border-radius: 6px; }
    .wheel { display: flex; gap: 12px; padding: 8px 10px; border-bottom: 1px solid #eef2f6; break-inside: avoid; }
    .wheel-data { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .photos { display: flex; gap: 6px; flex-wrap: wrap; justify-content: flex-end; max-width: 60%; }
    .photos img { width: 110px; height: 82px; object-fit: cover; border-radius: 4px; border: 1px solid #e5e7eb; }
    .foot { margin-top: 48px; display: flex; justify-content: space-between; align-items: flex-end; break-inside: avoid; }
    .sign { width: 260px; text-align: center; font-size: 11px; color: #475569; }
    .sign .line { border-top: 1px solid #94a3b8; margin-bottom: 4px; }
    .muted { color: #64748b; } .small { font-size: 11.5px; }
    @media print {
      :host { background: #fff; padding: 0; }
      .no-print { display: none !important; }
      .sheet { box-shadow: none; padding: 0; max-width: none; }
      @page { size: A4; margin: 14mm; }
    }
    @media (max-width: 720px) {
      .client, .summary { grid-template-columns: 1fr 1fr; } .sheet { padding: 16px; }
      .wheel { flex-direction: column; } .photos { max-width: none; justify-content: flex-start; }
    }
  `,
})
export class QuoteReport {
  readonly id = input.required<string>();
  /** ?avance=N: report of that partial delivery only. */
  readonly avance = input<string | undefined>();
  private quotes = inject(QuotesApi);
  private work = inject(WorkApi);
  protected data = signal<{ q: QuoteDetail; w: JobWork } | null>(null);
  protected invoiceNumbers = () => this.data()?.q.invoices.map((i) => i.number).join(', ') ?? '';
  protected showPhotos = true;
  protected showPrices = false;
  protected showNotes = true;
  protected UNIT = PRODUCT_UNIT;
  protected MT = MOVEMENT_TYPE;
  protected clp = clp;
  protected num = num;
  protected formatDate = formatDate;
  protected company = toSignal(inject(CompanyApi).get(), { initialValue: null });
  protected contact = companyContact;
  protected formatDateTime = formatDateTime;

  protected received = computed(() => this.sumMoves('in'));
  protected delivered = computed(() => this.sumMoves('out'));
  protected batch = computed(() => {
    const n = Number(this.avance());
    return n ? this.data()?.q.batches.find((b) => b.number === n) ?? null : null;
  });
  protected reportDate = computed(() => {
    const q = this.data()?.q;
    return this.batch()?.doneAt ?? q?.completedAt ?? q?.workClose?.doneAt ?? new Date().toISOString();
  });
  protected sumWheels = (s: number, g: VehicleGroup) => s + g.wheels.length;
  protected unitOf(lineId: string) {
    const l = this.data()?.q.lines.find((x) => x.id === lineId);
    return l?.unit ? PRODUCT_UNIT[l.unit].short : '';
  }

  /** Wheels grouped by vehicle plate, in the order they were worked. */
  protected groups = computed<VehicleGroup[]>(() => {
    const d = this.data();
    if (!d) return [];
    const map = new Map<string, VehicleGroup>();
    const b = this.batch();
    const wheels = b ? d.w.wheels.filter((w) => w.batchId === b.id) : d.w.wheels;
    for (const w of [...wheels].sort((a, b) => a.workedAt.localeCompare(b.workedAt))) {
      const plate = w.plate || 'Sin patente';
      let g = map.get(plate);
      if (!g) {
        const v = d.w.vehicles.find((x) => x.id === w.vehicleId || x.plate === w.plate);
        g = { plate, description: v ? [v.brand, v.model, v.year].filter(Boolean).join(' ') : '', wheels: [] };
        map.set(plate, g);
      }
      g.wheels.push(w);
    }
    return [...map.values()];
  });

  constructor() {
    effect(() => forkJoin({ q: this.quotes.get(this.id()), w: this.work.work(this.id()) }).subscribe((d) => {
      this.data.set(d);
      document.title = `${this.avance() ? 'Avance ' + this.avance() + ' ' : 'Reporte '}${d.q.code} - ${d.q.client.tradeName || d.q.client.name}`;
    }));
  }

  protected join(...parts: (string | null)[]) {
    return parts.filter(Boolean).join(' ');
  }

  private sumMoves(direction: 'in' | 'out') {
    return (this.data()?.w.movements ?? []).filter((m) => MOVEMENT_TYPE[m.type].direction === direction).reduce((s, m) => s + m.tireCount, 0);
  }

  protected print() {
    window.print();
  }
}

