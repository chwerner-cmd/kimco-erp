import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ClientsApi } from '../../core/api';
import { errorMessage } from '../../core/auth';
import { ClientListItem, Contact } from '../../core/models';
import { ProductsApi, QuotesApi } from '../../core/sales-api';
import { PRODUCT_UNIT, clp, lineTotal, toDateInput } from '../../core/sales-format';
import { Product, QuoteLine, SaveQuote } from '../../core/sales-models';
import { ToastService } from '../../core/toast';
import { Icon } from '../../shared/icon';

const DEFAULT_TERMS = `Precios netos en pesos chilenos, más IVA.
Forma de pago: 30 días desde la emisión de la factura.
Validez de la oferta: según fecha indicada.`;

/** Create (/ventas/cotizaciones/nueva) or edit (/ventas/cotizaciones/:id/editar) a quote. */
@Component({
  selector: 'app-quote-editor',
  imports: [FormsModule, RouterLink, Icon],
  template: `
    <div class="page">
      <a [routerLink]="id() ? ['/ventas/cotizaciones', id()] : ['/ventas/cotizaciones']" class="back"><app-icon name="arrow-left" /> {{ id() ? code() : 'Cotizaciones' }}</a>
      <div class="page-header">
        <div>
          <h1>{{ id() ? 'Editar ' + code() : 'Nueva cotización' }}</h1>
          <p class="subtitle">Los precios son netos; el IVA se calcula al final.</p>
        </div>
      </div>

      @if (error()) { <div class="alert alert-danger mb"><app-icon name="alert" /> {{ error() }}</div> }

      <div class="split">
        <div class="stack">
          <section class="card card-body grid-2">
            <div class="field span-2">
              <label for="q-client" class="required">Cliente</label>
              <select id="q-client" class="select" [ngModel]="clientId()" (ngModelChange)="setClient($event)" [disabled]="!!id()">
                <option [ngValue]="''" disabled>Selecciona un cliente</option>
                @for (c of clients(); track c.id) { <option [ngValue]="c.id">{{ c.tradeName || c.name }}{{ c.taxId ? ' · ' + c.taxId : '' }}</option> }
              </select>
            </div>
            <div class="field">
              <label for="q-contact">Atención a</label>
              <select id="q-contact" class="select" [(ngModel)]="contactId">
                <option [ngValue]="null">—</option>
                @for (k of contacts(); track k.id) { <option [ngValue]="k.id">{{ k.fullName }}{{ k.position ? ' · ' + k.position : '' }}</option> }
              </select>
            </div>
            <div class="field">
              <label for="q-valid">Válida hasta</label>
              <input id="q-valid" type="date" class="input" [(ngModel)]="validUntil" />
            </div>
            <div class="field span-2">
              <label for="q-title">Título / referencia</label>
              <input id="q-title" class="input" [(ngModel)]="title" maxlength="200" placeholder="Ej: Tratamiento flota camionetas faena norte" />
            </div>
          </section>

          <section class="card">
            <div class="card-header"><h3>Detalle</h3>
              <div class="row">
                <!-- Plain select (no ngModel): reset to the placeholder after each pick so it works as an "add" menu. -->
                <select class="select add" (change)="addProduct($any($event.target).value); $any($event.target).value = ''" aria-label="Agregar producto">
                  <option value="" selected disabled>+ Agregar producto…</option>
                  @for (p of products(); track p.id) { <option [value]="p.id">{{ p.code }} · {{ p.name }} ({{ clp(p.unitPrice) }})</option> }
                </select>
                <button class="btn btn-sm" (click)="addFree()"><app-icon name="plus" /> Línea libre</button>
              </div>
            </div>
            <div class="table-wrap">
              <table class="table lines">
                <thead><tr><th>Descripción</th><th class="w-qty">Cant.</th><th class="w-price">Precio neto</th><th class="w-disc">Desc. %</th><th class="w-total">Total</th><th></th></tr></thead>
                <tbody>
                  @for (l of lines(); track $index; let i = $index) {
                    <tr>
                      <td>
                        <input class="input" [(ngModel)]="l.description" (ngModelChange)="touch()" aria-label="Descripción" />
                        @if (unitOf(l); as u) { <span class="xs muted">{{ u }}</span> }
                      </td>
                      <td><input class="input num" type="number" min="0" step="1" [(ngModel)]="l.quantity" (ngModelChange)="touch()" aria-label="Cantidad" /></td>
                      <td><input class="input num" type="number" min="0" step="10" [(ngModel)]="l.unitPrice" (ngModelChange)="touch()" aria-label="Precio" /></td>
                      <td><input class="input num" type="number" min="0" max="100" [(ngModel)]="l.discountPercent" (ngModelChange)="touch()" aria-label="Descuento" /></td>
                      <td class="num nowrap strong">{{ clp(lineTotal(l)) }}</td>
                      <td><button class="btn btn-ghost btn-icon btn-sm" (click)="remove(i)" aria-label="Quitar línea"><app-icon name="trash" /></button></td>
                    </tr>
                  } @empty {
                    <tr><td colspan="6" class="muted center">Agrega productos o líneas libres.</td></tr>
                  }
                </tbody>
              </table>
            </div>
          </section>

          <section class="card card-body grid-2">
            <div class="field span-2">
              <label for="q-notes">Observaciones (se imprimen)</label>
              <textarea id="q-notes" class="textarea" rows="2" [(ngModel)]="notes" placeholder="Detalles del servicio, vehículos incluidos, plazos…"></textarea>
            </div>
            <div class="field span-2">
              <label for="q-terms">Condiciones comerciales</label>
              <textarea id="q-terms" class="textarea" rows="3" [(ngModel)]="terms"></textarea>
            </div>
          </section>
        </div>

        <aside class="card totals">
          <div class="card-body stack">
            <div class="t-row"><span>Subtotal neto</span><strong>{{ clp(subtotal()) }}</strong></div>
            <div class="t-row"><span>IVA 19%</span><span>{{ clp(tax()) }}</span></div>
            <div class="t-row total"><span>Total</span><strong>{{ clp(subtotal() + tax()) }}</strong></div>
            @if (wheels()) { <div class="badge badge-brand">{{ wheels() }} ruedas a trabajar</div> }
            <button class="btn btn-primary btn-block" (click)="save()" [disabled]="saving()"><app-icon name="check" /> {{ id() ? 'Guardar cambios' : 'Crear cotización' }}</button>
            <p class="xs muted center">Se guarda como borrador. Luego podrás imprimirla, enviarla y aprobarla.</p>
          </div>
        </aside>
      </div>
    </div>
  `,
  styles: `
    .back { display: inline-flex; align-items: center; gap: 6px; color: var(--text-3); margin-bottom: 14px; font-size: 13px; }
    .mb { margin-bottom: 16px; }
    .add { width: auto; max-width: 300px; height: 30px; font-size: 13px; }
    .lines td { vertical-align: top; padding: 8px 10px; }
    .lines .input { height: 34px; }
    .num { text-align: right; }
    .lines td:first-child { min-width: 240px; }
    .w-qty { width: 80px; } .w-price { width: 115px; } .w-disc { width: 76px; } .w-total { width: 105px; text-align: right; }
    .center { text-align: center; }
    .totals { position: sticky; top: calc(var(--topbar-h) + 16px); }
    .t-row { display: flex; justify-content: space-between; }
    .t-row.total { font-size: 18px; border-top: 1px solid var(--border); padding-top: 10px; }
    .btn-block { height: 42px; }
    @media (max-width: 720px) { .w-price, .w-disc { width: 100px; } }
  `,
})
export class QuoteEditor {
  readonly id = input<string>();
  /** ?cliente=<id> preselects the client (from the client page). */
  readonly cliente = input<string>();

  private api = inject(QuotesApi);
  private clientsApi = inject(ClientsApi);
  private router = inject(Router);
  private toast = inject(ToastService);
  protected products = toSignal(inject(ProductsApi).active(), { initialValue: [] as Product[] });
  protected clp = clp;
  protected lineTotal = lineTotal;

  protected clients = signal<ClientListItem[]>([]);
  protected contacts = signal<Contact[]>([]);
  protected clientId = signal('');
  protected code = signal('');
  protected lines = signal<QuoteLine[]>([]);
  private version = signal(0);
  protected saving = signal(false);
  protected error = signal('');
  protected contactId: string | null = null;
  protected title = '';
  protected validUntil = toDateInput(new Date(Date.now() + 15 * 86400000));
  protected notes = '';
  protected terms = DEFAULT_TERMS;

  protected subtotal = computed(() => { this.version(); return this.lines().reduce((s, l) => s + lineTotal(l), 0); });
  protected tax = computed(() => Math.round(this.subtotal() * 0.19));
  protected wheels = computed(() => {
    this.version();
    const byId = new Map(this.products().map((p) => [p.id, p]));
    return this.lines().reduce((s, l) => {
      const p = l.productId ? byId.get(l.productId) : undefined;
      return s + (p?.countsWheels ? Math.round((Number(l.quantity) || 0) * Math.max(1, p.wheelsPerUnit)) : 0);
    }, 0);
  });

  constructor() {
    this.clientsApi.list({ pageSize: 500 }).subscribe((r) => this.clients.set(r.items));
    effect(() => {
      const id = this.id();
      const pre = this.cliente();
      if (id) this.loadQuote(id);
      else if (pre) this.setClient(pre);
    });
  }

  protected touch() {
    this.version.update((v) => v + 1);
  }

  protected unitOf(l: QuoteLine) {
    const p = l.productId ? this.products().find((x) => x.id === l.productId) : undefined;
    if (!p) return '';
    return p.countsWheels ? `${PRODUCT_UNIT[p.unit].label} · ${Math.round((Number(l.quantity) || 0) * p.wheelsPerUnit)} ruedas` : PRODUCT_UNIT[p.unit].label;
  }

  protected setClient(id: string) {
    this.clientId.set(id);
    this.contacts.set([]);
    if (!id) return;
    this.clientsApi.get(id).subscribe((c) => {
      this.contacts.set(c.contacts);
      if (!this.contactId) this.contactId = c.contacts.find((k) => k.isPrimary)?.id ?? null;
    });
  }

  protected addProduct(productId: string) {
    const p = this.products().find((x) => x.id === productId);
    if (!p) return;
    this.lines.update((ls) => [...ls, { productId: p.id, description: p.name, quantity: p.unit === 'Wheel' ? 4 : 1, unitPrice: p.unitPrice, discountPercent: 0 }]);
  }

  protected addFree() {
    this.lines.update((ls) => [...ls, { productId: null, description: '', quantity: 1, unitPrice: 0, discountPercent: 0 }]);
  }

  protected remove(i: number) {
    this.lines.update((ls) => ls.filter((_, j) => j !== i));
  }

  private loadQuote(id: string) {
    this.api.get(id).subscribe({
      next: (q) => {
        if (q.status !== 'Draft' && q.status !== 'Sent') {
          this.toast.info('Esta cotización ya no se puede editar.');
          this.router.navigate(['/ventas/cotizaciones', id]);
          return;
        }
        this.code.set(q.code);
        this.contactId = q.contact?.id ?? null;
        this.setClient(q.client.id);
        this.title = q.title ?? '';
        this.validUntil = toDateInput(q.validUntil);
        this.notes = q.notes ?? '';
        this.terms = q.terms ?? '';
        this.lines.set(q.lines.map((l) => ({ productId: l.productId, description: l.description, quantity: l.quantity, unitPrice: l.unitPrice, discountPercent: l.discountPercent })));
      },
      error: (e) => this.error.set(errorMessage(e)),
    });
  }

  protected save() {
    this.error.set('');
    if (!this.clientId()) return this.error.set('Selecciona el cliente.');
    const lines = this.lines().map((l) => ({
      productId: l.productId, description: l.description.trim(), quantity: Number(l.quantity) || 0,
      unitPrice: Number(l.unitPrice) || 0, discountPercent: Number(l.discountPercent) || 0,
    }));
    if (!lines.length) return this.error.set('Agrega al menos una línea.');
    if (lines.some((l) => !l.description || l.quantity <= 0)) return this.error.set('Cada línea necesita descripción y cantidad mayor a 0.');

    const body: SaveQuote = {
      clientId: this.clientId(), contactId: this.contactId, ownerId: null, title: this.title.trim() || null, issueDate: null,
      validUntil: this.validUntil ? new Date(this.validUntil + 'T12:00:00').toISOString() : null,
      notes: this.notes.trim() || null, terms: this.terms.trim() || null, lines,
    };
    this.saving.set(true);
    const id = this.id();
    if (id) {
      this.api.update(id, body).subscribe({
        next: () => { this.toast.success('Cotización guardada.'); this.router.navigate(['/ventas/cotizaciones', id]); },
        error: (e) => { this.saving.set(false); this.error.set(errorMessage(e)); },
      });
    } else {
      this.api.create(body).subscribe({
        next: (q) => { this.toast.success(`Cotización ${q.code} creada.`); this.router.navigate(['/ventas/cotizaciones', q.id]); },
        error: (e) => { this.saving.set(false); this.error.set(errorMessage(e)); },
      });
    }
  }
}
