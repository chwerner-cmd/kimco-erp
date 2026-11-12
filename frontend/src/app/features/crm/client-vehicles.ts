import { Component, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Observable } from 'rxjs';
import { AuthService, Perm, errorMessage } from '../../core/auth';
import { options } from '../../core/format';
import { VehiclesApi } from '../../core/sales-api';
import { VEHICLE_TYPE } from '../../core/sales-format';
import { SaveVehicle, Vehicle } from '../../core/sales-models';
import { ToastService } from '../../core/toast';
import { Icon } from '../../shared/icon';
import { Dialog, EmptyState } from '../../shared/ui';

/** Client's fleet: vehicles by plate with how many wheels we've worked on each. */
@Component({
  selector: 'app-client-vehicles',
  imports: [FormsModule, Icon, Dialog, EmptyState],
  template: `
    @if (canEdit) { <button class="btn btn-sm" (click)="openCreate()"><app-icon name="plus" /> Agregar vehículo</button> }
    @if (vehicles().length) {
      <div class="table-wrap mt-2">
        <table class="table">
          <thead><tr><th>Patente</th><th>Tipo</th><th class="hide-mobile">Marca / modelo</th><th class="num">Ruedas</th><th class="num">Trabajadas</th></tr></thead>
          <tbody>
            @for (v of vehicles(); track v.id) {
              <tr [class.clickable]="canEdit" (click)="canEdit && openEdit(v)">
                <td class="primary-cell"><span class="plate">{{ v.plate }}</span></td>
                <td>{{ VT[v.type] }}</td>
                <td class="hide-mobile">{{ join(v.brand, v.model, v.year) || '—' }}</td>
                <td class="num">{{ v.wheelCount }}</td>
                <td class="num strong">{{ v.wheelsDone }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    } @else {
      <app-empty icon="briefcase" title="Sin vehículos registrados" text="Se agregan aquí o automáticamente al registrar ruedas con una patente nueva en la app." />
    }

    <app-dialog [open]="open()" (closed)="open.set(false)" [title]="editingId ? 'Editar vehículo' : 'Nuevo vehículo'" [width]="480">
      @if (error()) { <div class="alert alert-danger mb">{{ error() }}</div> }
      <div class="grid-2">
        <div class="field"><label for="v-plate" class="required">Patente</label><input id="v-plate" class="input upper" [(ngModel)]="m.plate" maxlength="12" placeholder="KXRT21" /></div>
        <div class="field"><label for="v-type">Tipo</label>
          <select id="v-type" class="select" [(ngModel)]="m.type" (ngModelChange)="m.wheelCount = $event === 'Truck' ? 6 : $event === 'Motorcycle' ? 2 : m.wheelCount">
            @for (t of types; track t.value) { <option [ngValue]="t.value">{{ t.label }}</option> }
          </select></div>
        <div class="field"><label for="v-brand">Marca</label><input id="v-brand" class="input" [(ngModel)]="m.brand" /></div>
        <div class="field"><label for="v-model">Modelo</label><input id="v-model" class="input" [(ngModel)]="m.model" /></div>
        <div class="field"><label for="v-year">Año</label><input id="v-year" type="number" class="input" [(ngModel)]="m.year" /></div>
        <div class="field"><label for="v-wheels">N° de ruedas</label><input id="v-wheels" type="number" min="1" class="input" [(ngModel)]="m.wheelCount" /></div>
        <div class="field span-2"><label for="v-notes">Notas</label><input id="v-notes" class="input" [(ngModel)]="m.notes" /></div>
      </div>
      <div dialog-footer>
        <button class="btn" (click)="open.set(false)">Cancelar</button>
        <button class="btn btn-primary" (click)="save()" [disabled]="saving()">Guardar</button>
      </div>
    </app-dialog>
  `,
  styles: `
    .num { text-align: right; }
    .plate { font-family: ui-monospace, Consolas, monospace; background: #fff8db; border: 1px solid #e5d48a; border-radius: 4px; padding: 1px 6px; letter-spacing: .06em; }
    .upper { text-transform: uppercase; }
    .mb { margin-bottom: 12px; }
  `,
})
export class ClientVehicles {
  readonly clientId = input.required<string>();
  private api = inject(VehiclesApi);
  private toast = inject(ToastService);
  private auth = inject(AuthService);
  protected canEdit = this.auth.can(Perm.ClientsManage) || this.auth.can(Perm.FieldWork);
  protected VT = VEHICLE_TYPE;
  protected types = options(VEHICLE_TYPE);
  protected join = (...parts: unknown[]) => parts.filter((p) => p !== null && p !== undefined && p !== '').join(' ');

  protected vehicles = signal<Vehicle[]>([]);
  protected open = signal(false);
  protected saving = signal(false);
  protected error = signal('');
  protected editingId: string | null = null;
  protected m: SaveVehicle = this.empty();

  constructor() {
    effect(() => this.load(this.clientId()));
  }

  private load(clientId: string) {
    this.api.list(clientId).subscribe((v) => this.vehicles.set(v));
  }

  protected openCreate() {
    this.editingId = null;
    this.m = this.empty();
    this.error.set('');
    this.open.set(true);
  }

  protected openEdit(v: Vehicle) {
    this.editingId = v.id;
    this.m = { plate: v.plate, type: v.type, brand: v.brand, model: v.model, year: v.year, wheelCount: v.wheelCount, notes: v.notes };
    this.error.set('');
    this.open.set(true);
  }

  protected save() {
    if (!this.m.plate.trim()) return this.error.set('Ingresa la patente.');
    const body: SaveVehicle = {
      ...this.m, brand: this.m.brand?.trim() || null, model: this.m.model?.trim() || null, notes: this.m.notes?.trim() || null,
      year: this.m.year ? Number(this.m.year) : null, wheelCount: Number(this.m.wheelCount) || 4,
    };
    this.saving.set(true);
    const req: Observable<unknown> = this.editingId
      ? this.api.update(this.clientId(), this.editingId, body)
      : this.api.create(this.clientId(), body);
    req.subscribe({
      next: () => {
        this.saving.set(false);
        this.open.set(false);
        this.toast.success('Vehículo guardado.');
        this.load(this.clientId());
      },
      error: (e) => {
        this.saving.set(false);
        this.error.set(errorMessage(e));
      },
    });
  }

  private empty(): SaveVehicle {
    return { plate: '', type: 'Pickup', brand: null, model: null, year: null, wheelCount: 4, notes: null };
  }
}
