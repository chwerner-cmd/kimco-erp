import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Observable, firstValueFrom } from 'rxjs';
import { errorMessage } from '../../core/auth';
import { formatDateTime, timeAgo } from '../../core/format';
import { compressPhoto, photoName } from '../../core/images';
import { QuotesApi, WorkApi } from '../../core/sales-api';
import { JOB_STAGE, MOVEMENT_TYPE, PRODUCT_UNIT, QUOTE_STATUS, WHEEL_POSITIONS, num } from '../../core/sales-format';
import { CreateMovement, JobWork, MovementType, Photo, QuoteMaterial, SaveWheel, WheelRecord } from '../../core/sales-models';
import { ToastService } from '../../core/toast';
import { Icon } from '../../shared/icon';
import { Photos } from '../sales/sales-shared';

interface PendingPhoto {
  file: File;
  preview: string;
}

type Sheet = 'movement' | 'wheel' | 'close' | null;

/**
 * One job in the field: register tire movements (count + photos + who received) and each wheel worked on.
 * Query params from the home: ?cita=<appointment>&tipo=<MovementType>&neumaticos=<n> open the movement form prefilled.
 */
@Component({
  selector: 'app-field-job',
  imports: [FormsModule, RouterLink, Icon, Photos],
  template: `
    <div class="wrap">
      <a routerLink="/terreno" class="back"><app-icon name="arrow-left" /> Inicio</a>

      @if (w(); as w) {
        <header class="head card">
          <div class="xs muted">{{ w.code }} · <span class="badge" [class]="QS[w.status].badge">{{ QS[w.status].label }}</span></div>
          <h1>{{ w.client.tradeName || w.client.name }}</h1>
          @if (w.title) { <p class="muted small">{{ w.title }}</p> }
          <div class="stats">
            <div>
              <span class="big">{{ w.wheelsDone }}@if (w.expectedWheels) { <small>/{{ w.expectedWheels }}</small> }</span>
              <span class="xs muted">ruedas trabajadas</span>
            </div>
            <div>
              <span class="big" [class.warn]="w.tiresWithKimco > 0">{{ w.tiresWithKimco }}</span>
              <span class="xs muted">neumáticos con Kimco</span>
            </div>
          </div>
          @if (w.expectedWheels) { <div class="progress"><span [style.width.%]="pct()"></span></div> }
        </header>

        @if (accepts() && w.stage; as st) {
          <div class="next" [class.done]="fieldDone()">
            <app-icon [name]="fieldDone() ? 'check-circle' : JS[st].icon" [size]="20" />
            <div><strong>{{ fieldDone() ? 'Nada pendiente en terreno' : JS[st].label }}</strong><p>{{ JS[st].field }}</p></div>
          </div>
          @if (fieldDone()) {
            <a routerLink="/terreno" class="btn btn-block done-btn"><app-icon name="check" /> Volver al inicio</a>
          }
          @if (st === 'InWorkshop') {
            @if (w.batches.length) {
              <div class="batch-info">
                <strong>{{ w.batches.length }} {{ w.batches.length === 1 ? 'avance parcial' : 'avances parciales' }}</strong>
                <span>{{ batchWheels() }} neumáticos terminados · {{ deliverable() }} por entregar@if (unbatched()) { · {{ unbatched() }} {{ unbatched() === 1 ? 'rueda nueva' : 'ruedas nuevas' }} sin avance }</span>
              </div>
            }
            <div class="close-pair">
              <button class="btn btn-lg close-btn" (click)="openClose('batch')"><app-icon name="check" /> Avance parcial</button>
              <button class="btn btn-primary btn-lg close-btn" (click)="openClose('final')"><app-icon name="check-circle" /> {{ w.batches.length ? 'Cierre final' : 'Cerrar trabajo' }}</button>
            </div>
          } @else if (st === 'ReadyToDeliver' && w.workClose) {
            <button class="btn btn-block close-btn edit" (click)="openClose()"><app-icon name="edit" /> Editar cierre de taller</button>
          }
        }
        @if (!accepts()) {
          <div class="alert alert-warning"><app-icon name="alert" /> Este trabajo está {{ QS[w.status].label.toLowerCase() }}; no se pueden registrar cambios.</div>
        } @else {
          <div class="big-actions">
            <button class="action" (click)="openMovement()"><app-icon name="refresh" [size]="26" /><span>Movimiento</span><small>Retiro, recepción o entrega</small></button>
            <button class="action primary" (click)="openWheel()"><app-icon name="check-circle" [size]="26" /><span>Registrar rueda</span><small>Con fotos</small></button>
          </div>
        }

        <div class="tabs-m">
          <button [class.active]="tab() === 'wheels'" (click)="tab.set('wheels')">Ruedas ({{ w.wheels.length }})</button>
          <button [class.active]="tab() === 'movements'" (click)="tab.set('movements')">Movimientos ({{ w.movements.length }})</button>
        </div>

        @if (tab() === 'wheels') {
          @if (accepts() && w.wheels.length) { <p class="small muted center">Toca una rueda para corregirla o eliminarla.</p> }
          @for (r of w.wheels; track r.id) {
            <article class="card item" (click)="accepts() && openWheel(r)">
              <div class="row">
                <span class="plate">{{ r.plate || 'S/P' }}</span>
                <strong class="grow">{{ r.position || 'Sin posición' }}</strong>
                <span class="xs muted">{{ timeAgo(r.workedAt) }}</span>
              </div>
              <div class="small muted mt-1">{{ join(r.tireBrand, r.tireSize) || 'Neumático sin datos' }}@if (r.serial) { · DOT {{ r.serial }} }</div>
              @if (r.productName) { <div class="small">{{ r.productName }}@if (r.productQuantity) { · {{ r.productQuantity }} }</div> }
              <div class="mt-2" (click)="$event.stopPropagation()"><app-photos [photos]="r.photos" [small]="true" /></div>
            </article>
          } @empty { <p class="muted center pad">Aún no hay ruedas registradas.</p> }
        } @else {
          @for (m of w.movements; track m.id) {
            <article class="card item">
              <div class="row">
                <app-icon [name]="MT[m.type].icon" />
                <strong class="grow">{{ MT[m.type].label }}</strong>
                <span class="badge" [class.badge-success]="MT[m.type].direction === 'in'" [class.badge-info]="MT[m.type].direction === 'out'">{{ m.tireCount }}</span>
              </div>
              <div class="small muted mt-1">{{ fmt(m.occurredAt) }} · {{ m.registeredBy.fullName }}@if (m.counterpartName) { · {{ m.counterpartName }} }</div>
              @if (m.notes) { <p class="small mt-1">{{ m.notes }}</p> }
              <div class="mt-2"><app-photos [photos]="m.photos" [small]="true" /></div>
            </article>
          } @empty { <p class="muted center pad">Sin movimientos registrados.</p> }
        }
      } @else {
        <div class="card pad"><div class="skeleton" style="width: 60%"></div><div class="skeleton mt-3" style="width: 40%"></div></div>
      }
    </div>

    <!-- ===== Movement sheet ===== -->
    @if (sheet() === 'movement') {
      <div class="sheet" role="dialog" aria-label="Registrar movimiento">
        <div class="sheet-head"><button class="btn btn-ghost btn-icon" (click)="close()" aria-label="Cerrar"><app-icon name="x" /></button><h2>Movimiento de neumáticos</h2></div>
        <div class="sheet-body">
          <span class="label">¿Qué pasó?</span>
          <div class="choices">
            @for (t of movementTypes(); track t) {
              <button type="button" class="choice" [class.active]="mv.type === t" (click)="setType(t)">
                <app-icon [name]="MT[t].icon" /> {{ MT[t].label }}
              </button>
            }
          </div>
          <p class="xs muted">{{ MT[mv.type].hint }}</p>

          <span class="label mt-4">Cantidad de neumáticos</span>
          <div class="stepper">
            <button type="button" (click)="mv.tireCount = max0(mv.tireCount - 1)" aria-label="Uno menos">−</button>
            <input type="number" inputmode="numeric" min="0" [(ngModel)]="mv.tireCount" aria-label="Cantidad" />
            <button type="button" (click)="mv.tireCount = mv.tireCount + 1" aria-label="Uno más">+</button>
          </div>
          @if (expectedHint()) { <p class="xs muted center">{{ expectedHint() }}</p> }

          @if (mv.type !== 'WorkOnSite') {
            <label class="label mt-4" for="mv-name">{{ MT[mv.type].direction === 'out' ? '¿Quién recibe?' : '¿Quién entrega?' }} (cliente)</label>
            <input id="mv-name" class="input lg" [(ngModel)]="mv.counterpartName" placeholder="Nombre" autocomplete="off" />
            <input class="input lg mt-2" [(ngModel)]="mv.counterpartId" placeholder="RUT (opcional)" autocomplete="off" aria-label="RUT" />
          }
          <label class="label mt-4" for="mv-notes">Observaciones</label>
          <textarea id="mv-notes" class="textarea" rows="2" [(ngModel)]="mv.notes" placeholder="Estado de los neumáticos, faltantes, daños…"></textarea>

          <span class="label mt-4">Fotos ({{ pending().length }})</span>
          <p class="xs muted">Fotografía los neumáticos contados y, si puedes, la guía o firma.</p>
          <div class="shots">
            @for (p of pending(); track p.preview; let i = $index) {
              <div class="shot"><img [src]="p.preview" alt="Foto" /><button (click)="removePending(i)" aria-label="Quitar foto">×</button></div>
            }
            <label class="add-shot"><app-icon name="plus" [size]="22" /><span>Foto</span>
              <input type="file" accept="image/*" capture="environment" (change)="addPhotos($event)" hidden />
            </label>
            <label class="add-shot"><app-icon name="note" [size]="20" /><span>Galería</span>
              <input type="file" accept="image/*" multiple (change)="addPhotos($event)" hidden />
            </label>
          </div>
        </div>
        <div class="sheet-foot">
          <button class="btn btn-primary btn-lg" (click)="saveMovement()" [disabled]="saving()">{{ saving() ? progress() : 'Guardar movimiento' }}</button>
        </div>
      </div>
    }

    <!-- ===== Workshop close sheet ===== -->
    @if (sheet() === 'close' && w(); as w) {
      <div class="sheet" role="dialog" [attr.aria-label]="closeTitle()">
        <div class="sheet-head"><button class="btn btn-ghost btn-icon" (click)="close()" aria-label="Cerrar"><app-icon name="x" /></button><h2>{{ closeTitle() }}</h2></div>
        <div class="sheet-body">
          <p class="small muted">Ruedas registradas: <strong>{{ w.wheelsDone }}</strong>@if (w.expectedWheels) { · cotizadas: <strong>{{ w.expectedWheels }}</strong> } · con Kimco: <strong>{{ w.tiresWithKimco }}</strong></p>

          @if (closeMode() === 'batch') {
            <span class="label mt-2">Terminado en este avance</span>
            <p class="xs muted">Solo lo de este lote: esos neumáticos quedan listos para entregar y facturar. El resto de la OC sigue pendiente.</p>
          } @else {
            <span class="label mt-2">Cantidades finales</span>
            <p class="xs muted">{{ w.batches.length ? 'Total realmente ejecutado de la OC, incluidos los avances. Lo que no llegó queda como saldo no ejecutado.' : 'Confirma lo que realmente se hizo; puede ser más o menos de lo cotizado.' }}</p>
          }
          @for (l of w.lines; track l.id) {
            <div class="close-line">
              <div class="grow"><strong>{{ l.description }}</strong><div class="xs muted">Cotizado: {{ num(l.quantity) }} {{ UNIT[l.unit].short }}@if (w.batches.length) { · en avances: {{ num(batchedQty(l.id)) }} }</div></div>
              <input type="number" inputmode="decimal" min="0" step="any" class="input lg qty" [(ngModel)]="finalQty[l.id]" [attr.aria-label]="'Cantidad final de ' + l.description" />
            </div>
          }

          <span class="label mt-4">Materiales usados</span>
          @for (m of materials; track $index) {
            <div class="mat-row">
              <input class="input" [(ngModel)]="m.description" placeholder="Ej: Sellante KIMCO" list="field-mat-list" aria-label="Material" />
              <input type="number" inputmode="decimal" min="0" step="any" class="input qty-sm" [(ngModel)]="m.quantity" aria-label="Cantidad" />
              <input class="input unit" [(ngModel)]="m.unit" placeholder="L, un" aria-label="Unidad" />
              <button class="btn btn-ghost btn-icon" (click)="materials.splice($index, 1)" aria-label="Quitar material"><app-icon name="x" /></button>
            </div>
          }
          <datalist id="field-mat-list">@for (n of w.materialNames; track n) { <option [value]="n"></option> }</datalist>
          <button class="btn mt-2" (click)="materials.push({ description: '', quantity: 1, unit: null })"><app-icon name="plus" /> Agregar material</button>

          <label class="label mt-4" for="cw-notes">Observaciones del trabajo</label>
          <textarea id="cw-notes" class="textarea" rows="3" [(ngModel)]="closeNotes" placeholder="Neumáticos con daño, ruedas no tratadas, faltantes…"></textarea>
        </div>
        <div class="sheet-foot">
          <button class="btn btn-primary btn-lg" (click)="saveClose()" [disabled]="saving()">{{ saving() ? 'Guardando…' : closeMode() === 'batch' ? 'Registrar avance' : w.workClose ? 'Guardar cambios' : w.batches.length ? 'Hacer cierre final' : 'Cerrar trabajo' }}</button>
        </div>
      </div>
    }

    <!-- ===== Wheel sheet ===== -->
    @if (sheet() === 'wheel') {
      <div class="sheet" role="dialog" aria-label="Registrar rueda">
        <div class="sheet-head"><button class="btn btn-ghost btn-icon" (click)="close()" aria-label="Cerrar"><app-icon name="x" /></button>
          <h2>{{ editing() ? 'Rueda registrada' : 'Registrar rueda' }}</h2>
          @if (!editing() && w()?.expectedWheels) { <span class="badge badge-brand">{{ (w()?.wheelsDone ?? 0) + 1 }} de {{ w()?.expectedWheels }}</span> }
        </div>
        <div class="sheet-body">
          <span class="label">Vehículo</span>
          <div class="choices">
            @for (v of w()?.vehicles ?? []; track v.id) {
              <button type="button" class="choice plate-choice" [class.active]="wh.vehicleId === v.id" (click)="pickVehicle(v.id)">
                <span class="plate">{{ v.plate }}</span><small>{{ v.brand || '' }} {{ v.model || '' }}</small>
              </button>
            }
            <button type="button" class="choice" [class.active]="newPlate()" (click)="pickVehicle(null)"><app-icon name="plus" /> Otra patente</button>
          </div>
          @if (newPlate()) {
            <input class="input lg upper mt-2" [(ngModel)]="wh.plate" placeholder="Patente, ej: KXRT21" autocomplete="off" aria-label="Patente" />
          }

          <span class="label mt-4">Posición</span>
          <div class="choices">
            @for (p of positions; track p) {
              <button type="button" class="choice" [class.active]="wh.position === p" [class.used]="usedPositions().has(p) && wh.position !== p" (click)="wh.position = p">{{ p }}</button>
            }
          </div>

          <div class="grid2 mt-4">
            <div><label class="label" for="wh-brand">Marca neumático</label><input id="wh-brand" class="input lg" [(ngModel)]="wh.tireBrand" list="brands" /></div>
            <div><label class="label" for="wh-size">Medida</label><input id="wh-size" class="input lg upper" [(ngModel)]="wh.tireSize" placeholder="265/70 R16" /></div>
          </div>
          <datalist id="brands">@for (b of brands; track b) { <option [value]="b"></option> }</datalist>
          <label class="label mt-4" for="wh-serial">DOT / N° de serie</label>
          <input id="wh-serial" class="input lg upper" [(ngModel)]="wh.serial" placeholder="Opcional" autocomplete="off" />

          <div class="grid2 mt-4">
            <div>
              <label class="label" for="wh-prod">Producto</label>
              <select id="wh-prod" class="select lg" [(ngModel)]="wh.productId">
                <option [ngValue]="null">—</option>
                @for (p of w()?.products ?? []; track p.id) { <option [ngValue]="p.id">{{ p.name }}</option> }
              </select>
            </div>
            <div><label class="label" for="wh-qty">Cantidad aplicada</label><input id="wh-qty" type="number" inputmode="decimal" class="input lg" [(ngModel)]="wh.productQuantity" placeholder="ml" /></div>
          </div>
          <label class="label mt-4" for="wh-notes">Observaciones</label>
          <textarea id="wh-notes" class="textarea" rows="2" [(ngModel)]="wh.notes" placeholder="Pinchazos previos, desgaste, daños…"></textarea>

          <span class="label mt-4">Fotos</span>
          @if (editing(); as e) { <app-photos [photos]="e.photos" /> }
          <div class="shots mt-2">
            @for (p of pending(); track p.preview; let i = $index) {
              <div class="shot"><img [src]="p.preview" alt="Foto" /><button (click)="removePending(i)" aria-label="Quitar foto">×</button></div>
            }
            <label class="add-shot"><app-icon name="plus" [size]="22" /><span>Foto</span>
              <input type="file" accept="image/*" capture="environment" (change)="addPhotos($event)" hidden />
            </label>
            <label class="add-shot"><app-icon name="note" [size]="20" /><span>Galería</span>
              <input type="file" accept="image/*" multiple (change)="addPhotos($event)" hidden />
            </label>
          </div>
          @if (editing()) {
            <button class="btn btn-danger mt-4" (click)="deleteWheel()"><app-icon name="trash" /> Eliminar este registro</button>
          }
        </div>
        <div class="sheet-foot">
          @if (editing()) {
            <button class="btn btn-primary btn-lg" (click)="saveWheel(false)" [disabled]="saving()">{{ saving() ? progress() : 'Guardar cambios' }}</button>
          } @else {
            <button class="btn btn-lg" (click)="saveWheel(false)" [disabled]="saving()">Guardar</button>
            <button class="btn btn-primary btn-lg" (click)="saveWheel(true)" [disabled]="saving()">{{ saving() ? progress() : 'Guardar y siguiente' }}</button>
          }
        </div>
      </div>
    }
  `,
  styles: `
    .wrap { padding: 12px 14px; max-width: 640px; margin: 0 auto; }
    .back { display: inline-flex; gap: 6px; align-items: center; color: var(--text-3); font-size: 14px; margin-bottom: 10px; }
    .head { padding: 16px; margin-bottom: 12px; }
    .next { display: flex; gap: 10px; align-items: flex-start; padding: 12px 14px; border-radius: 12px; margin-bottom: 12px; background: var(--brand-50); color: var(--brand-700); }
    .next p { margin: 2px 0 0; color: var(--text-2); font-size: 14px; }
    .next.done { background: var(--success-bg); color: var(--success); }
    .done-btn { margin-bottom: 12px; height: 48px; }
    .head h1 { font-size: 20px; margin-top: 4px; }
    .stats { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 12px; }
    .stats > div { display: flex; flex-direction: column; }
    .big { font-size: 28px; font-weight: 700; line-height: 1.1; }
    .big small { font-size: 16px; color: var(--text-3); font-weight: 500; }
    .warn { color: var(--warning); }
    .progress { height: 8px; border-radius: 999px; background: var(--neutral-bg); overflow: hidden; margin-top: 10px; }
    .progress span { display: block; height: 100%; background: var(--success); }
    .big-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 14px; }
    .action { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 16px 8px; border-radius: 14px; border: 1px solid var(--border); background: var(--surface); cursor: pointer; font-weight: 600; font-size: 15px; color: var(--text); }
    .action small { font-weight: 400; color: var(--text-3); font-size: 12px; }
    .action.primary { background: var(--brand-600); color: #fff; border-color: var(--brand-600); }
    .action.primary small { color: #ffedd5; }
    .tabs-m { display: flex; gap: 6px; margin-bottom: 10px; }
    .tabs-m button { flex: 1; padding: 10px; border-radius: 10px; border: 1px solid var(--border); background: var(--surface); font-weight: 500; cursor: pointer; }
    .tabs-m button.active { background: var(--text); color: #fff; border-color: var(--text); }
    .card.item { padding: 12px 14px; margin-bottom: 8px; display: block; }
    .grow { flex: 1; min-width: 0; }
    .plate { font-family: ui-monospace, Consolas, monospace; background: #fff8db; border: 1px solid #e5d48a; border-radius: 4px; padding: 1px 6px; letter-spacing: .06em; font-weight: 700; font-size: 13px; color: #111; }
    .center { text-align: center; } .pad { padding: 20px; }
    /* Full-screen sheet */
    .sheet { position: fixed; inset: 0; z-index: 100; background: var(--surface); display: flex; flex-direction: column; animation: up .18s ease-out; }
    @keyframes up { from { transform: translateY(16px); opacity: 0; } }
    .sheet-head { display: flex; align-items: center; gap: 8px; padding: 10px 12px; padding-top: calc(10px + env(safe-area-inset-top)); border-bottom: 1px solid var(--border); }
    .sheet-head h2 { font-size: 17px; flex: 1; }
    .sheet-body { flex: 1; overflow-y: auto; padding: 16px; display: flex; flex-direction: column; }
    /* Without this the column squeezes inputs to fit instead of scrolling. */
    .sheet-body > * { flex-shrink: 0; }
    .sheet-foot { display: flex; gap: 10px; padding: 12px 16px; padding-bottom: calc(12px + env(safe-area-inset-bottom)); border-top: 1px solid var(--border); background: var(--surface-2); }
    .sheet-foot .btn { flex: 1; }
    .btn-lg { height: 50px; font-size: 16px; }
    .label { display: block; font-size: 13px; font-weight: 600; color: var(--text-2); margin-bottom: 6px; }
    .input.lg, .select.lg { height: 48px; font-size: 16px; }
    .upper { text-transform: uppercase; }
    .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .choices { display: flex; flex-wrap: wrap; gap: 8px; }
    .choice { display: inline-flex; gap: 6px; align-items: center; min-height: 44px; padding: 8px 14px; border-radius: 12px; border: 1.5px solid var(--border-strong); background: var(--surface); font-size: 15px; cursor: pointer; color: var(--text); }
    .choice.active { border-color: var(--brand-600); background: var(--brand-50); color: var(--brand-700); font-weight: 600; }
    .choice.used { opacity: .5; }
    .plate-choice { flex-direction: column; align-items: flex-start; gap: 2px; }
    .plate-choice small { color: var(--text-3); font-size: 11px; }
    .stepper { display: flex; align-items: center; justify-content: center; gap: 12px; }
    .stepper button { width: 64px; height: 64px; border-radius: 16px; border: 1px solid var(--border-strong); background: var(--surface-2); font-size: 30px; cursor: pointer; }
    .stepper input { width: 110px; height: 64px; text-align: center; font-size: 32px; font-weight: 700; border: 1px solid var(--border-strong); border-radius: 16px; }
    .close-btn { display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 52px; margin: 0 0 14px; border-radius: 14px; }
    .close-btn.edit { height: 44px; }
    .close-pair { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .close-pair .close-btn { padding: 0 8px; }
    .batch-info { display: flex; flex-direction: column; gap: 2px; padding: 10px 14px; margin-bottom: 12px; border-radius: 12px; background: var(--brand-50); color: var(--text-2); font-size: 13px; }
    .batch-info strong { color: var(--text); font-size: 14px; }
    .close-line { display: flex; gap: 12px; align-items: center; padding: 10px 0; border-bottom: 1px solid var(--border); }
    .close-line .qty { width: 96px; text-align: center; font-size: 20px; font-weight: 700; }
    .mat-row { display: flex; gap: 6px; align-items: center; margin-top: 8px; }
    .mat-row .input:first-child { flex: 1; min-width: 0; }
    .mat-row .qty-sm { width: 72px; } .mat-row .unit { width: 64px; }
    .shots { display: flex; flex-wrap: wrap; gap: 8px; }
    .shot { position: relative; width: 84px; height: 84px; border-radius: 10px; overflow: hidden; }
    .shot img { width: 100%; height: 100%; object-fit: cover; }
    .shot button { position: absolute; top: 4px; right: 4px; width: 24px; height: 24px; border-radius: 50%; border: 0; background: rgba(0,0,0,.6); color: #fff; font-size: 16px; line-height: 1; cursor: pointer; }
    .add-shot { width: 84px; height: 84px; border-radius: 10px; border: 2px dashed var(--border-strong); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; color: var(--text-2); cursor: pointer; font-size: 12px; }
  `,
})
export class FieldJob {
  readonly id = input.required<string>();
  readonly cita = input<string>();
  readonly tipo = input<string>();
  readonly neumaticos = input<string>();

  private api = inject(WorkApi);
  private quotes = inject(QuotesApi);
  protected UNIT = PRODUCT_UNIT;
  protected num = num;
  private router = inject(Router);
  private toast = inject(ToastService);
  protected QS = QUOTE_STATUS;
  protected MT = MOVEMENT_TYPE;
  /** Tires enter a job one way only: pickup at the client or reception at the workshop, never both for the same tires. */
  protected movementTypes = computed(() => {
    const w = this.w();
    const has = (t: MovementType) => !!w?.movements.some((m) => m.type === t);
    const pickup = has('PickupAtClient') || (w?.fulfillment !== 'DropOff' && !has('ReceivedAtWorkshop'));
    return (Object.keys(MOVEMENT_TYPE) as MovementType[]).filter((t) => t !== (pickup ? 'ReceivedAtWorkshop' : 'PickupAtClient'));
  });
  protected positions = WHEEL_POSITIONS;
  protected brands = ['Bridgestone', 'Michelin', 'Goodyear', 'Continental', 'Pirelli', 'Firestone', 'Hankook', 'Yokohama', 'BFGoodrich', 'Dunlop', 'Kumho', 'Maxxis', 'Triangle', 'Linglong'];
  protected timeAgo = timeAgo;
  protected fmt = formatDateTime;
  protected join = (...parts: unknown[]) => parts.filter((p) => p !== null && p !== undefined && p !== '').join(' ');

  protected w = signal<JobWork | null>(null);
  protected tab = signal<'wheels' | 'movements'>('wheels');
  protected sheet = signal<Sheet>(null);
  protected saving = signal(false);
  protected progress = signal('Guardando…');
  protected pending = signal<PendingPhoto[]>([]);
  protected editing = signal<WheelRecord | null>(null);
  protected newPlate = signal(false);
  private autoOpened = false;

  protected accepts = computed(() => this.w()?.status === 'Approved' || this.w()?.status === 'InProgress');
  protected JS = JOB_STAGE;
  protected fieldDone = computed(() => this.w()?.stage === 'ToInvoice' || this.w()?.stage === 'Closed');
  protected pct = computed(() => {
    const w = this.w();
    return w && w.expectedWheels ? Math.min(100, Math.round((w.wheelsDone / w.expectedWheels) * 100)) : 0;
  });
  /** Positions already registered for the selected vehicle, so the next free one is suggested. */
  protected usedPositions = computed(() => {
    this.vehicleVersion();
    const vid = this.wh.vehicleId;
    return new Set((this.w()?.wheels ?? []).filter((r) => vid && r.vehicleId === vid).map((r) => r.position ?? ''));
  });
  private vehicleVersion = signal(0);

  protected mv: CreateMovement = this.emptyMovement();
  protected wh: SaveWheel = this.emptyWheel();

  constructor() {
    effect(() => {
      this.id();
      this.load();
    });
  }

  private load(after?: () => void) {
    this.api.work(this.id()).subscribe({
      next: (w) => {
        this.w.set(w);
        after?.();
        if (!this.autoOpened && this.cita() && this.accepts()) {
          this.autoOpened = true;
          this.openMovement();
        }
      },
      error: (e) => {
        this.toast.error(errorMessage(e, 'No se encontró el trabajo.'));
        this.router.navigate(['/terreno']);
      },
    });
  }

  protected expectedHint = computed(() => {
    const w = this.w();
    if (!w) return '';
    if (this.sheet() !== 'movement') return '';
    return w.tiresWithKimco > 0 ? `Kimco tiene ${w.tiresWithKimco} neumáticos de este cliente.` : w.expectedWheels ? `La cotización considera ${w.expectedWheels} ruedas.` : '';
  });

  // ---------- Movement ----------

  protected openMovement() {
    const w = this.w();
    this.mv = this.emptyMovement();
    const t = this.tipo();
    if (t && t in MOVEMENT_TYPE) this.mv.type = t as MovementType;
    else if (w && w.tiresWithKimco > 0 && (w.workClose || this.deliverable() > 0)) this.mv.type = 'DeliveredToClient';
    else if (!this.movementTypes().includes(this.mv.type)) this.mv.type = 'ReceivedAtWorkshop';
    this.mv.appointmentId = this.cita() ?? null;
    const n = Number(this.neumaticos());
    this.mv.tireCount = n > 0 ? n : this.suggestedCount(this.mv.type);
    this.pending.set([]);
    this.sheet.set('movement');
  }

  protected setType(t: MovementType) {
    this.mv.type = t;
    if (!this.neumaticos()) this.mv.tireCount = this.suggestedCount(t);
  }

  private suggestedCount(t: MovementType) {
    const w = this.w();
    if (!w) return 0;
    if (MOVEMENT_TYPE[t].direction === 'out') return !w.workClose && w.batches.length ? this.deliverable() : w.tiresWithKimco;
    return w.expectedWheels || 0;
  }

  protected max0(n: number) {
    return Math.max(0, n);
  }

  protected async saveMovement() {
    const count = Number(this.mv.tireCount);
    if (!(count >= 0)) return this.toast.error('Indica la cantidad de neumáticos.');
    if (MOVEMENT_TYPE[this.mv.type].direction !== 'none' && count === 0) return this.toast.error('La cantidad debe ser mayor a 0.');
    this.saving.set(true);
    this.progress.set('Guardando…');
    try {
      const m = await firstValueFrom(this.api.addMovement(this.id(), {
        ...this.mv, tireCount: count, counterpartName: this.mv.counterpartName?.trim() || null,
        counterpartId: this.mv.counterpartId?.trim() || null, notes: this.mv.notes?.trim() || null,
      }));
      const failed = await this.uploadPending((blob, name) => this.api.addMovementPhoto(m.id, blob, name), 'movimiento');
      const label = MOVEMENT_TYPE[this.mv.type].label;
      this.toast.success(failed ? `Listo: ${label.toLowerCase()} guardado; ${failed} foto(s) no se pudieron subir.` : `Listo: ${label.toLowerCase()} · ${count} neumáticos.`);
      this.sheet.set(null);
      // A pickup or a delivery ends the driver's task: back to the list. A workshop reception continues with the wheels.
      if (this.mv.type === 'PickupAtClient' || this.mv.type === 'DeliveredToClient' || this.mv.type === 'CollectedAtWorkshop') {
        this.router.navigate(['/terreno']);
        return;
      }
      this.tab.set('movements');
      this.clearAppointmentParams();
      this.load();
    } catch (e) {
      this.toast.error(errorMessage(e));
    } finally {
      this.saving.set(false);
    }
  }

  /** After the appointment's hand-over is saved, drop ?cita=… so a reload doesn't reopen the form. */
  private clearAppointmentParams() {
    if (this.cita()) this.router.navigate([], { queryParams: {}, replaceUrl: true });
  }

  // ---------- Wheel ----------

  protected openWheel(existing?: WheelRecord) {
    this.pending.set([]);
    if (existing) {
      this.editing.set(existing);
      this.wh = {
        vehicleId: existing.vehicleId, plate: null, position: existing.position, tireBrand: existing.tireBrand,
        tireSize: existing.tireSize, serial: existing.serial, productId: existing.productId,
        productQuantity: existing.productQuantity, notes: existing.notes, workedAt: null,
      };
      this.newPlate.set(!existing.vehicleId);
    } else {
      this.editing.set(null);
      const last = this.w()?.wheels[0];
      this.wh = {
        ...this.emptyWheel(),
        // Most jobs are several wheels of the same vehicle with the same tire: start from the last one.
        vehicleId: last?.vehicleId ?? this.w()?.vehicles[0]?.id ?? null,
        tireBrand: last?.tireBrand ?? null,
        tireSize: last?.tireSize ?? null,
        productId: last?.productId ?? this.w()?.products[0]?.id ?? null,
        productQuantity: last?.productQuantity ?? null,
      };
      this.newPlate.set(!this.wh.vehicleId);
      this.vehicleVersion.update((v) => v + 1);
      this.wh.position = this.nextPosition();
    }
    this.sheet.set('wheel');
  }

  protected pickVehicle(id: string | null) {
    this.wh.vehicleId = id;
    this.newPlate.set(id === null);
    if (id) this.wh.plate = null;
    this.vehicleVersion.update((v) => v + 1);
    if (!this.editing()) this.wh.position = this.nextPosition();
  }

  private nextPosition() {
    const used = this.usedPositions();
    return this.positions.find((p) => !used.has(p)) ?? null;
  }

  protected async saveWheel(next: boolean) {
    if (!this.wh.vehicleId && !this.wh.plate?.trim()) return this.toast.error('Elige el vehículo o escribe la patente.');
    const body: SaveWheel = {
      ...this.wh,
      plate: this.wh.vehicleId ? null : this.wh.plate?.trim() || null,
      tireBrand: this.wh.tireBrand?.trim() || null,
      tireSize: this.wh.tireSize?.trim() || null,
      serial: this.wh.serial?.trim() || null,
      notes: this.wh.notes?.trim() || null,
      productQuantity: this.wh.productQuantity === null || (this.wh.productQuantity as unknown) === '' ? null : Number(this.wh.productQuantity),
    };
    this.saving.set(true);
    this.progress.set('Guardando…');
    try {
      const editing = this.editing();
      const saved = await firstValueFrom(editing ? this.api.updateWheel(editing.id, body) : this.api.addWheel(this.id(), body));
      const failed = await this.uploadPending((blob, name) => this.api.addWheelPhoto(saved.id, blob, name), 'rueda');
      this.toast.success(failed ? `Rueda guardada; ${failed} foto(s) no se pudieron subir.` : editing ? 'Rueda actualizada.' : 'Rueda registrada.');
      this.tab.set('wheels');
      this.load(() => {
        if (next) {
          const keep = { ...body, vehicleId: saved.vehicleId };
          this.openWheel();
          // Same vehicle and tire for the next one; position advances to the next free.
          this.wh = { ...this.wh, vehicleId: keep.vehicleId, tireBrand: keep.tireBrand, tireSize: keep.tireSize, productId: keep.productId, productQuantity: keep.productQuantity };
          this.newPlate.set(!keep.vehicleId);
          this.vehicleVersion.update((v) => v + 1);
          this.wh.position = this.nextPosition();
        } else {
          this.sheet.set(null);
        }
      });
    } catch (e) {
      this.toast.error(errorMessage(e));
    } finally {
      this.saving.set(false);
    }
  }

  protected deleteWheel() {
    const e = this.editing();
    if (!e || !confirm('¿Eliminar este registro de rueda y sus fotos?')) return;
    this.api.deleteWheel(e.id).subscribe({
      next: () => {
        this.toast.success('Registro eliminado.');
        this.sheet.set(null);
        this.load();
      },
      error: (err) => this.toast.error(errorMessage(err)),
    });
  }

  // ---------- Photos ----------

  protected addPhotos(ev: Event) {
    const input = ev.target as HTMLInputElement;
    const files = Array.from(input.files ?? []).filter((f) => f.type.startsWith('image/'));
    this.pending.update((list) => [...list, ...files.map((file) => ({ file, preview: URL.createObjectURL(file) }))]);
    input.value = '';
  }

  protected removePending(i: number) {
    this.pending.update((list) => {
      URL.revokeObjectURL(list[i].preview);
      return list.filter((_, j) => j !== i);
    });
  }

  /** Compresses and uploads pending photos one by one. Returns how many failed. */
  private async uploadPending(upload: (blob: Blob, name: string) => Observable<Photo>, prefix: string) {
    const list = this.pending();
    let failed = 0;
    for (let i = 0; i < list.length; i++) {
      this.progress.set(`Subiendo foto ${i + 1} de ${list.length}…`);
      try {
        const blob = await compressPhoto(list[i].file);
        await firstValueFrom(upload(blob, photoName(prefix)));
      } catch {
        failed++;
      }
    }
    list.forEach((p) => URL.revokeObjectURL(p.preview));
    this.pending.set([]);
    return failed;
  }

  // ---------- Workshop close ----------

  protected finalQty: Record<string, number> = {};
  protected materials: QuoteMaterial[] = [];
  protected closeNotes = '';
  /** Partial delivery (avance) or the final workshop close. */
  protected closeMode = signal<'final' | 'batch'>('final');
  protected closeTitle = computed(() => {
    const w = this.w();
    if (this.closeMode() === 'batch') return `Avance parcial N° ${(w?.batches.length ?? 0) + 1}`;
    return w?.batches.length ? 'Cierre final de la OC' : 'Cerrar trabajo de taller';
  });
  protected batchWheels = computed(() => (this.w()?.batches ?? []).reduce((s, b) => s + b.wheels, 0));
  /** Tires of the closed batches not handed back yet. */
  protected deliverable = computed(() => {
    const w = this.w();
    if (!w) return 0;
    const out = w.movements.filter((m) => MOVEMENT_TYPE[m.type].direction === 'out').reduce((s, m) => s + m.tireCount, 0);
    const closed = this.batchWheels();
    return Math.max(0, closed ? Math.min(closed - out, w.tiresWithKimco) : w.tiresWithKimco);
  });
  protected unbatched = computed(() => (this.w()?.wheels ?? []).filter((x) => !x.batchId).length);
  protected batchedQty = (lineId: string) => (this.w()?.batches ?? [])
    .reduce((s, b) => s + (b.lines.find((l) => l.quoteLineId === lineId)?.quantity ?? 0), 0);

  protected openClose(mode: 'final' | 'batch' = 'final') {
    const w = this.w();
    if (!w) return;
    this.closeMode.set(mode);
    if (mode === 'batch') {
      // The wheels registered since the last batch, for the (single) wheel line; the rest starts at 0.
      const wheelLines = w.lines.filter((l) => l.wheels > 0);
      this.finalQty = {};
      for (const l of w.lines) {
        const perUnit = l.wheels && l.quantity ? l.wheels / l.quantity : 0;
        this.finalQty[l.id] = wheelLines.length === 1 && l === wheelLines[0] && perUnit && this.unbatched()
          ? Math.round((this.unbatched() / perUnit) * 100) / 100 : 0;
      }
      this.materials = [];
      this.closeNotes = '';
      this.sheet.set('close');
      return;
    }
    // Same suggestion as the ERP: the single wheel line takes the wheels actually registered; the rest, the quoted quantity.
    const wheelLines = w.lines.filter((l) => l.wheels > 0);
    this.finalQty = {};
    for (const l of w.lines) {
      const perUnit = l.wheels && l.quantity ? l.wheels / l.quantity : 0;
      const suggested = wheelLines.length === 1 && l === wheelLines[0] && w.wheelsDone && perUnit
        ? Math.round((w.wheelsDone / perUnit) * 100) / 100 : l.quantity;
      const fromBatches = w.batches.length && !l.wheels ? this.batchedQty(l.id) : null;
      this.finalQty[l.id] = l.finalQuantity ?? fromBatches ?? suggested;
    }
    this.materials = (w.workClose?.materials ?? []).map((m) => ({ ...m }));
    this.closeNotes = w.workClose?.notes ?? '';
    this.sheet.set('close');
  }

  protected saveClose() {
    const w = this.w();
    if (!w) return;
    const lines = w.lines.map((l) => ({ lineId: l.id, finalQuantity: Number(this.finalQty[l.id]) }));
    if (lines.some((l) => !(l.finalQuantity >= 0))) return this.toast.error('Revisa las cantidades finales.');
    const materials = this.materials.filter((m) => m.description.trim())
      .map((m) => ({ description: m.description.trim(), quantity: Number(m.quantity) || 0, unit: m.unit?.trim() || null }));
    const body = { lines, materials, notes: this.closeNotes.trim() || null };
    if (this.closeMode() === 'batch') {
      if (!lines.some((l) => l.finalQuantity > 0)) return this.toast.error('Indica qué se terminó en este avance.');
      this.saving.set(true);
      this.quotes.createBatch(this.id(), body).subscribe({
        next: (r) => {
          this.saving.set(false);
          this.sheet.set(null);
          this.toast.success(`Avance N° ${r.number} registrado. Ya puedes entregar esos neumáticos.`);
          this.load();
        },
        error: (e) => {
          this.saving.set(false);
          this.toast.error(errorMessage(e));
        },
      });
      return;
    }
    const editing = !!w.workClose;
    this.saving.set(true);
    this.quotes.closeWork(this.id(), body).subscribe({
      next: () => {
        this.saving.set(false);
        this.sheet.set(null);
        this.toast.success(editing ? 'Cierre de taller actualizado.' : 'Trabajo de taller cerrado. Listo para entregar.');
        this.load();
      },
      error: (e) => {
        this.saving.set(false);
        this.toast.error(errorMessage(e));
      },
    });
  }

  protected close() {
    if (this.saving()) return;
    this.pending().forEach((p) => URL.revokeObjectURL(p.preview));
    this.pending.set([]);
    this.sheet.set(null);
  }

  private emptyMovement(): CreateMovement {
    return { type: 'PickupAtClient', occurredAt: null, tireCount: 0, location: null, counterpartName: null, counterpartId: null, notes: null, appointmentId: null };
  }

  private emptyWheel(): SaveWheel {
    return { vehicleId: null, plate: null, position: null, tireBrand: null, tireSize: null, serial: null, productId: null, productQuantity: null, notes: null, workedAt: null };
  }
}
