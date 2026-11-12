import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Observable } from 'rxjs';
import { AuthService, Perm, errorMessage } from '../../core/auth';
import { options } from '../../core/format';
import { ProductsApi } from '../../core/sales-api';
import { PRODUCT_UNIT, clp } from '../../core/sales-format';
import { Product, SaveProduct } from '../../core/sales-models';
import { ToastService } from '../../core/toast';
import { Icon } from '../../shared/icon';
import { Dialog, EmptyState } from '../../shared/ui';

@Component({
  selector: 'app-products-page',
  imports: [FormsModule, Icon, Dialog, EmptyState],
  template: `
    <div class="page">
      <div class="page-header">
        <div>
          <h1>Productos y servicios</h1>
          <p class="subtitle">Catálogo para cotizar. Los precios son netos (sin IVA). Marca "cuenta ruedas" en lo que se instala por rueda.</p>
        </div>
        @if (canManage) {
          <div class="actions"><button class="btn btn-primary" (click)="openCreate()"><app-icon name="plus" /> Nuevo producto</button></div>
        }
      </div>

      <div class="card">
        <div class="toolbar">
          <div class="input-icon">
            <app-icon name="search" />
            <input class="input" placeholder="Buscar por nombre o código" [(ngModel)]="q" aria-label="Buscar" />
          </div>
          <label class="switch small"><input type="checkbox" [(ngModel)]="showInactive" /> Mostrar inactivos</label>
        </div>
        <div class="table-wrap">
          <table class="table">
            <thead><tr><th>Código</th><th>Producto</th><th>Unidad</th><th class="num">Precio neto</th><th class="hide-mobile">Ruedas</th><th>Estado</th></tr></thead>
            <tbody>
              @for (p of filtered(); track p.id) {
                <tr [class.clickable]="canManage" (click)="canManage && openEdit(p)">
                  <td class="nowrap"><code>{{ p.code }}</code></td>
                  <td><div class="primary-cell">{{ p.name }}</div>@if (p.description) { <div class="secondary">{{ p.description }}</div> }</td>
                  <td>{{ UNIT[p.unit].label }}</td>
                  <td class="num nowrap">{{ clp(p.unitPrice) }}</td>
                  <td class="hide-mobile">
                    @if (p.countsWheels) { <span class="badge badge-brand">{{ p.wheelsPerUnit }} por {{ p.unit === 'Vehicle' ? 'vehículo' : 'unidad' }}</span> } @else { — }
                  </td>
                  <td><span class="badge dot" [class.badge-success]="p.isActive">{{ p.isActive ? 'Activo' : 'Inactivo' }}</span></td>
                </tr>
              } @empty {
                <tr><td colspan="6"><app-empty icon="briefcase" title="Sin productos" text="Crea los productos y servicios que cotizas." /></td></tr>
              }
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <app-dialog [open]="formOpen()" (closed)="formOpen.set(false)" [title]="editingId ? 'Editar producto' : 'Nuevo producto'" [width]="560">
      @if (error()) { <div class="alert alert-danger mb">{{ error() }}</div> }
      <div class="grid-2">
        <div class="field">
          <label for="p-code" class="required">Código</label>
          <input id="p-code" class="input" [(ngModel)]="m.code" maxlength="40" placeholder="ZF-AUTO" />
        </div>
        <div class="field">
          <label for="p-unit">Unidad de venta</label>
          <select id="p-unit" class="select" [(ngModel)]="m.unit" (ngModelChange)="onUnit($event)">
            @for (u of units; track u.value) { <option [ngValue]="u.value">{{ u.label }}</option> }
          </select>
        </div>
        <div class="field span-2">
          <label for="p-name" class="required">Nombre</label>
          <input id="p-name" class="input" [(ngModel)]="m.name" maxlength="160" />
        </div>
        <div class="field span-2">
          <label for="p-desc">Descripción</label>
          <textarea id="p-desc" class="textarea" rows="2" [(ngModel)]="m.description"></textarea>
        </div>
        <div class="field">
          <label for="p-price" class="required">Precio neto (CLP)</label>
          <input id="p-price" type="number" min="0" step="10" class="input" [(ngModel)]="m.unitPrice" />
          <span class="hint">Con IVA: {{ clp(withTax()) }}</span>
        </div>
        <div class="field">
          <span class="label">Estado</span>
          <label class="switch"><input type="checkbox" [(ngModel)]="m.isActive" /> {{ m.isActive ? 'Activo' : 'Inactivo' }}</label>
        </div>
        <div class="field span-2 counts">
          <label class="switch">
            <input type="checkbox" [(ngModel)]="m.countsWheels" />
            <span><strong>Cuenta ruedas</strong><br /><span class="muted small">Cada unidad vendida equivale a ruedas a trabajar; la app de terreno controla ese total.</span></span>
          </label>
          @if (m.countsWheels) {
            <div class="row mt-2">
              <label for="p-wpu" class="small">Ruedas por unidad</label>
              <input id="p-wpu" type="number" min="1" max="50" class="input wpu" [(ngModel)]="m.wheelsPerUnit" />
            </div>
          }
        </div>
      </div>
      <div dialog-footer>
        <button class="btn" (click)="formOpen.set(false)">Cancelar</button>
        <button class="btn btn-primary" (click)="save()" [disabled]="saving()">Guardar</button>
      </div>
    </app-dialog>
  `,
  styles: `
    .num { text-align: right; }
    code { background: var(--neutral-bg); padding: 2px 6px; border-radius: 4px; font-size: 12px; }
    .mb { margin-bottom: 12px; }
    .counts { border: 1px solid var(--border); border-radius: var(--radius); padding: 12px; }
    .wpu { width: 90px; }
  `,
})
export class ProductsPage {
  private api = inject(ProductsApi);
  private toast = inject(ToastService);
  protected canManage = inject(AuthService).can(Perm.ProductsManage);
  protected UNIT = PRODUCT_UNIT;
  protected units = options(PRODUCT_UNIT);
  protected clp = clp;

  protected products = signal<Product[]>([]);
  protected q = '';
  protected showInactive = false;
  protected filtered = () => {
    const t = this.q.trim().toLowerCase();
    return this.products().filter((p) => (this.showInactive || p.isActive)
      && (!t || p.name.toLowerCase().includes(t) || p.code.toLowerCase().includes(t)));
  };

  protected formOpen = signal(false);
  protected saving = signal(false);
  protected error = signal('');
  protected editingId: string | null = null;
  protected m: SaveProduct = this.empty();
  protected withTax = () => Math.round((Number(this.m.unitPrice) || 0) * 1.19);

  constructor() {
    this.load();
  }

  private load() {
    this.api.list().subscribe((p) => this.products.set(p));
  }

  protected openCreate() {
    this.editingId = null;
    this.m = this.empty();
    this.error.set('');
    this.formOpen.set(true);
  }

  protected openEdit(p: Product) {
    this.editingId = p.id;
    const { id, ...rest } = p;
    this.m = { ...rest };
    this.error.set('');
    this.formOpen.set(true);
  }

  protected onUnit(u: string) {
    if (u === 'Wheel') { this.m.countsWheels = true; this.m.wheelsPerUnit = 1; }
    if (u === 'Vehicle') { this.m.countsWheels = true; this.m.wheelsPerUnit = 4; }
  }

  protected save() {
    if (!this.m.code.trim() || !this.m.name.trim()) return this.error.set('Completa el código y el nombre.');
    const body: SaveProduct = {
      ...this.m, unitPrice: Number(this.m.unitPrice) || 0, wheelsPerUnit: Number(this.m.wheelsPerUnit) || 1,
      description: this.m.description?.trim() || null,
    };
    this.saving.set(true);
    const req: Observable<unknown> = this.editingId ? this.api.update(this.editingId, body) : this.api.create(body);
    req.subscribe({
      next: () => {
        this.saving.set(false);
        this.formOpen.set(false);
        this.toast.success('Producto guardado.');
        this.load();
      },
      error: (e) => {
        this.saving.set(false);
        this.error.set(errorMessage(e));
      },
    });
  }

  private empty(): SaveProduct {
    return { code: '', name: '', description: null, unit: 'Wheel', unitPrice: 0, countsWheels: true, wheelsPerUnit: 1, isActive: true };
  }
}

