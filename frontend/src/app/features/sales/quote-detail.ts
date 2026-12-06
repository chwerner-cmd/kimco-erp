import { Component, computed, effect, inject, input, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService, Perm, errorMessage } from '../../core/auth';
import { formatDate, formatDateTime, formatTime, relativeDay } from '../../core/format';
import { PaymentsApi, ProductsApi, QuotesApi, WorkApi } from '../../core/sales-api';
import {
  APPOINTMENT_STATUS, APPOINTMENT_TYPE, CUSTOMER_DOC_TYPES, FULFILLMENT, JOB_STAGE, MOVEMENT_TYPE, PRODUCT_UNIT, QUOTE_STATUS, STAGE_ORDER, clp, jobSteps,
  num, toDateInput,
} from '../../core/sales-format';
import {
  AppointmentType, Expense, FulfillmentMode, Invoice, WorkBatch, JobStage, JobWork, Movement, Payment, QuoteDetail, paymentMethodLabel, QuoteLine, QuoteMaterial, QuoteStatus, WheelRecord,
} from '../../core/sales-models';
import { ToastService } from '../../core/toast';
import { Icon } from '../../shared/icon';
import { Dialog, EmptyState } from '../../shared/ui';
import { FollowUpDialogs, FollowUpItem, Timeline } from '../crm/crm-shared';
import { INVOICE_STATUS, PaymentDialog, invoiceStatus } from '../finance/finance-shared';
import { AppointmentDialog, MovementList, WheelTable } from './sales-shared';

type Tab = 'detail' | 'work' | 'schedule' | 'costs' | 'invoice' | 'followup';

@Component({
  selector: 'app-quote-detail',
  imports: [FormsModule, RouterLink, Icon, Dialog, EmptyState, Timeline, FollowUpItem, FollowUpDialogs, AppointmentDialog, MovementList, WheelTable, PaymentDialog],
  template: `
    <div class="page">
      <a routerLink="/ventas/cotizaciones" class="back"><app-icon name="arrow-left" /> Cotizaciones</a>

      @if (q(); as q) {
        <div class="page-header">
          <div>
            <div class="row wrap">
              <h1>{{ q.code }}</h1>
              <span class="badge" [class]="ST[q.status].badge">{{ ST[q.status].label }}</span>
            </div>
            <div class="muted mt-1">
              <a [routerLink]="['/crm/clients', q.client.id]">{{ q.client.tradeName || q.client.name }}</a>
              @if (q.title) { · {{ q.title }} }
              · emitida {{ formatDate(q.issueDate) }}
              @if (q.validUntil && (q.status === 'Draft' || q.status === 'Sent')) { · válida hasta {{ formatDate(q.validUntil) }} }
            </div>
          </div>
          <div class="actions">
            <a class="btn" [routerLink]="['/ventas/cotizaciones', q.id, 'imprimir']" target="_blank"><app-icon name="note" /> Imprimir / PDF</a>
            @if (q.workClose || q.batches.length) {
              <a class="btn" [routerLink]="['/ventas/cotizaciones', q.id, 'reporte']" target="_blank" title="Reporte final para el cliente: trabajos, ruedas y fotos"><app-icon name="check-circle" /> Reporte al cliente</a>
            }
            @if (editable() && can(P.QuotesManage)) {
              <a class="btn" [routerLink]="['/ventas/cotizaciones', q.id, 'editar']"><app-icon name="edit" /> Editar</a>
            }
            @if (q.status === 'Draft' && can(P.QuotesManage)) {
              <button class="btn" (click)="ask('Sent')"><app-icon name="send" /> Marcar enviada</button>
            }
            @if (editable() && can(P.QuotesApprove)) {
              <button class="btn" (click)="ask('Rejected')"><app-icon name="x" /> Rechazada</button>
              <button class="btn btn-primary" (click)="openAccept()"><app-icon name="check" /> Aceptada</button>
            }
            @if (isJob() && can(P.ScheduleManage)) {
              <button class="btn" (click)="schedule()"><app-icon name="calendar" /> Agendar</button>
            }
            @if ((q.status === 'Rejected' || q.status === 'Cancelled') && can(P.QuotesManage)) {
              <button class="btn" (click)="ask('Draft')"><app-icon name="refresh" /> Reabrir</button>
            }
            @if (can(P.QuotesManage) && q.status !== 'Completed') {
              <div class="more">
                <button class="btn btn-icon" (click)="moreOpen.set(!moreOpen())" aria-label="Más acciones">⋯</button>
                @if (moreOpen()) {
                  <div class="menu" role="menu">
                    @if (q.status === 'Approved' && !q.tiresReceived) { <button (click)="ask('Sent')">Volver a «Enviada»</button> }
                    @if (q.status !== 'Cancelled' && q.status !== 'Rejected') { <button class="danger" (click)="ask('Cancelled')">Anular cotización</button> }
                    @if (q.status === 'Draft') { <button class="danger" (click)="confirmDelete.set(true)">Eliminar borrador</button> }
                  </div>
                }
              </div>
            }
          </div>
        </div>

        @if ((q.status === 'Rejected' || q.status === 'Cancelled') && q.statusReason) {
          <div class="alert alert-danger mb"><app-icon name="alert" />
            <div><strong>{{ q.status === 'Rejected' ? 'Rechazada por el cliente' : 'Anulada' }}:</strong> {{ q.statusReason }}</div></div>
        }

        @if (q.stage; as st) {
          <div class="card flow mb">
            <ol class="steps">
              <li class="done"><span class="dot"><app-icon name="check" [size]="12" /></span>Aceptada</li>
              @for (s of steps(); track s.stage) {
                <li [class.done]="stepDone(s.stage)" [class.current]="s.stage === st"><span class="dot">
                  @if (stepDone(s.stage)) { <app-icon name="check" [size]="12" /> } @else { {{ $index + 2 }} }</span>{{ s.label }}</li>
              }
            </ol>
            <div class="next">
              <div class="grow">
                <span class="badge" [class]="JS[st].badge">{{ JS[st].label }}</span>
                @if (q.acceptance) { <span class="xs muted"> · {{ FM[q.acceptance.fulfillment].label }}</span> }
                <p class="mt-1">{{ nextText() }}</p>
              </div>
              <div class="row wrap">
                @switch (st) {
                  @case ('ToPickUp') {
                    @if (!pendingAppt('Pickup') && can(P.ScheduleManage)) { <button class="btn btn-primary" (click)="schedule()"><app-icon name="calendar" /> Agendar retiro</button> }
                  }
                  @case ('AwaitingDropOff') {
                    @if (can(P.FieldWork)) { <a class="btn btn-primary" [routerLink]="['/terreno/trabajo', q.id]" [queryParams]="{ tipo: 'ReceivedAtWorkshop', neumaticos: q.expectedWheels || null }">Registrar recepción</a> }
                  }
                  @case ('InWorkshop') {
                    @if (can(P.FieldWork)) { <a class="btn" [routerLink]="['/terreno/trabajo', q.id]"><app-icon name="check-circle" /> Registrar ruedas</a> }
                    @if (canCloseWork()) {
                      <button class="btn" (click)="openBatch()" title="Cerrar lo terminado hasta ahora para entregarlo y facturarlo">Avance parcial</button>
                      <button class="btn btn-primary" (click)="openCloseWork()">{{ q.batches.length ? 'Cierre final' : 'Cerrar trabajo de taller' }}</button>
                    }
                  }
                  @case ('ReadyToDeliver') {
                    @if (q.acceptance?.fulfillment === 'DropOff') {
                      @if (can(P.FieldWork)) { <a class="btn btn-primary" [routerLink]="['/terreno/trabajo', q.id]" [queryParams]="{ tipo: 'CollectedAtWorkshop', neumaticos: q.tiresWithKimco }">Registrar retiro del cliente</a> }
                    } @else {
                      @if (!pendingAppt('Delivery') && can(P.ScheduleManage)) { <button class="btn btn-primary" (click)="schedule()"><app-icon name="calendar" /> Agendar entrega</button> }
                      @if (can(P.FieldWork)) { <a class="btn" [routerLink]="['/terreno/trabajo', q.id]" [queryParams]="{ tipo: 'DeliveredToClient', neumaticos: q.tiresWithKimco }">Registrar entrega</a> }
                    }
                  }
                  @case ('ToInvoice') {
                    @if (can(P.QuotesApprove)) { <button class="btn btn-primary" (click)="openInvoice()"><app-icon name="check-circle" /> Adjuntar factura</button> }
                  }
                }
              </div>
            </div>
            @if (partial(); as p) {
              <div class="partial">
                <div class="grow">
                  <strong>Entregas parciales</strong>
                  <span class="small muted"> · {{ p.count }} {{ p.count === 1 ? 'avance' : 'avances' }}@if (q.expectedWheels) { · {{ p.wheels }} de {{ q.expectedWheels }} neumáticos terminados } · {{ q.tiresDelivered }} entregados · facturado {{ clp(billing().invoiced) }} de {{ clp(q.total) }}</span>
                  <div class="progress mt-1"><span [style.width.%]="p.pct"></span></div>
                </div>
                <div class="row wrap">
                  @if (p.deliverable > 0 && can(P.FieldWork)) {
                    <a class="btn btn-sm" [routerLink]="['/terreno/trabajo', q.id]"
                      [queryParams]="{ tipo: q.acceptance?.fulfillment === 'DropOff' ? 'CollectedAtWorkshop' : 'DeliveredToClient', neumaticos: p.deliverable }">Entregar {{ p.deliverable }}</a>
                  }
                  @if (p.uninvoiced.length && can(P.QuotesApprove)) {
                    <button class="btn btn-sm btn-primary" (click)="openInvoice(undefined, p.uninvoiced[0])">Facturar avance N° {{ p.uninvoiced[0].number }}</button>
                  }
                </div>
              </div>
            }
          </div>
        }

        <div class="kpis">
          <div class="kpi">
            <span class="muted xs">{{ q.workClose ? 'Total final (con IVA)' : 'Total con IVA' }}</span>
            <strong>{{ clp(q.workClose?.finalTotal ?? q.total) }}</strong>
            @if (q.workClose && q.workClose.finalTotal !== q.total) { <span class="xs muted">Cotizado: {{ clp(q.total) }}</span> }
          </div>
          <div class="kpi">
            <span class="muted xs">Ruedas trabajadas</span>
            <strong>{{ q.wheelsDone }}@if (q.expectedWheels) { <small> / {{ q.expectedWheels }}</small> }</strong>
            @if (q.expectedWheels) { <div class="progress"><span [style.width.%]="wheelPct()"></span></div> }
          </div>
          <div class="kpi">
            <span class="muted xs">Neumáticos con Kimco</span><strong [class.text-warning]="q.tiresWithKimco > 0" [class.text-danger]="q.tiresWithKimco < 0">{{ q.tiresWithKimco }}</strong>
            @if (q.tiresReceived) { <span class="xs muted">Recibidos {{ q.tiresReceived }} · entregados {{ q.tiresDelivered }}</span> }
            @if (q.tiresWithKimco < 0) {
              <span class="xs text-danger">Se entregaron más de los recibidos. <a href="" (click)="$event.preventDefault(); openWork()">Revisa los movimientos</a> y elimina el duplicado.</span>
            }
          </div>
          <div class="kpi">
            <span class="muted xs">{{ q.invoices.length ? (q.invoices.length === 1 ? 'Factura N° ' + q.invoices[0].number : q.invoices.length + ' facturas') : 'Próximo agendamiento' }}</span>
            @if (q.invoices.length) {
              <strong>{{ clp(billing().invoiced) }}</strong>
              @if (billing().balance > 0) { <span class="xs text-warning">Saldo por cobrar {{ clp(billing().balance) }}</span> }
              @else { <span class="xs text-success">Pagado</span> }
            }
            @else if (nextAppointment(); as a) { <strong>{{ relativeDay(a.scheduledAt) }}</strong><span class="xs muted">{{ AT[a.type].label }}</span> }
            @else { <strong class="muted">—</strong> }
          </div>
        </div>

        <div class="split">
          <div class="card">
            <div class="tabs" role="tablist">
              <button [class.active]="tab() === 'detail'" (click)="tab.set('detail')">Detalle</button>
              <button [class.active]="tab() === 'work'" (click)="openWork()">Trabajo <span class="badge">{{ q.wheelsDone }}</span></button>
              <button [class.active]="tab() === 'schedule'" (click)="tab.set('schedule')">Agenda <span class="badge">{{ q.appointments.length }}</span></button>
              <button [class.active]="tab() === 'costs'" (click)="openCosts()">Gastos @if (q.expenses.length) { <span class="badge">{{ q.expenses.length }}</span> }</button>
              <button [class.active]="tab() === 'invoice'" (click)="tab.set('invoice')">Facturas y pagos @if (q.invoices.length) { <span class="badge" [class.badge-success]="billing().balance <= 0">{{ q.invoices.length }}</span> }</button>
              <button [class.active]="tab() === 'followup'" (click)="tab.set('followup')">Seguimiento</button>
            </div>
            <div class="card-body">
              @switch (tab()) {
                @case ('detail') {
                  <div class="table-wrap">
                    <table class="table">
                      <thead><tr><th>Descripción</th><th class="num">Cant.</th><th class="num">Precio neto</th><th class="num">Desc.</th><th class="num">Total</th></tr></thead>
                      <tbody>
                        @for (l of q.lines; track l.id) {
                          <tr>
                            <td>{{ l.description }} @if (l.wheels) { <div class="xs muted">{{ l.wheels }} ruedas</div> }</td>
                            <td class="num nowrap">{{ num(l.quantity) }} <span class="xs muted">{{ UNIT[l.unit!].short }}</span></td>
                            <td class="num nowrap">{{ clp(l.unitPrice) }}</td>
                            <td class="num">{{ l.discountPercent ? l.discountPercent + '%' : '—' }}</td>
                            <td class="num nowrap strong">{{ clp(l.lineTotal) }}</td>
                          </tr>
                        }
                      </tbody>
                      <tfoot>
                        <tr><td colspan="4" class="num">Subtotal neto</td><td class="num strong">{{ clp(q.subtotal) }}</td></tr>
                        <tr><td colspan="4" class="num">IVA {{ q.taxRate * 100 }}%</td><td class="num">{{ clp(q.tax) }}</td></tr>
                        <tr class="grand"><td colspan="4" class="num">Total</td><td class="num">{{ clp(q.total) }}</td></tr>
                      </tfoot>
                    </table>
                  </div>
                  @if (q.notes) { <h3 class="mt-4">Observaciones</h3><p class="pre-line mt-1">{{ q.notes }}</p> }
                  @if (q.terms) { <h3 class="mt-4">Condiciones</h3><p class="pre-line mt-1 muted">{{ q.terms }}</p> }
                }
                @case ('work') {
                  @if (q.batches.length) {
                    <div class="close-box">
                      <div class="row wrap between">
                        <h3>Avances parciales</h3>
                        @if (isJob() && !q.workClose && canCloseWork()) {
                          <button class="btn btn-sm" (click)="openBatch()"><app-icon name="plus" /> Registrar avance</button>
                        }
                      </div>
                      <p class="small muted mt-1">La OC se ejecuta por partes: cada avance se entrega y factura por separado.
                        @if (batchStats().unbatched) { Hay <strong>{{ batchStats().unbatched }}</strong> {{ batchStats().unbatched === 1 ? 'rueda registrada' : 'ruedas registradas' }} que aún no están en un avance. }</p>
                      <div class="table-wrap mt-2">
                        <table class="table">
                          <thead><tr><th>Avance</th><th class="num">Neumáticos</th><th class="num">Total c/IVA</th><th>Factura</th><th></th></tr></thead>
                          <tbody>
                            @for (b of q.batches; track b.id) {
                              <tr>
                                <td><strong>N° {{ b.number }}</strong><div class="xs muted">{{ formatDate(b.doneAt) }}@if (b.doneBy) { · {{ b.doneBy.fullName }} }</div>
                                  <div class="xs muted">@for (l of b.lines; track l.quoteLineId) { {{ num(l.quantity) }} × {{ l.description }}@if (!$last) { · } }</div></td>
                                <td class="num">{{ b.wheels || '—' }}</td>
                                <td class="num nowrap strong">{{ clp(b.total) }}</td>
                                <td>@if (b.invoiceNumber) { <span class="badge badge-success">N° {{ b.invoiceNumber }}</span> }
                                  @else if (can(P.QuotesApprove)) { <button class="btn btn-sm btn-ghost" (click)="openInvoice(undefined, b)">Facturar</button> }
                                  @else { <span class="badge">Sin factura</span> }</td>
                                <td class="num nowrap">
                                  <a class="btn btn-sm btn-ghost" [routerLink]="['/ventas/cotizaciones', q.id, 'reporte']" [queryParams]="{ avance: b.number }" target="_blank" title="Informe de este avance para el cliente"><app-icon name="note" /></a>
                                  @if (isJob() && canCloseWork() && !b.invoiceId) {
                                    <button class="btn btn-sm btn-ghost" (click)="openBatch(b)" aria-label="Editar avance"><app-icon name="edit" /></button>
                                    @if ($last && !q.workClose) { <button class="btn btn-sm btn-ghost" (click)="deleteBatch(b)" aria-label="Eliminar avance"><app-icon name="trash" /></button> }
                                  }
                                </td>
                              </tr>
                            }
                          </tbody>
                          <tfoot><tr><td class="num">Avanzado</td><td class="num strong">{{ batchStats().wheels || '—' }}</td><td class="num strong">{{ clp(batchStats().total) }}</td><td colspan="2" class="small muted">de {{ clp(q.total) }} cotizado</td></tr></tfoot>
                        </table>
                      </div>
                    </div>
                  }
                  <div class="close-box">
                    <div class="row wrap between">
                      <h3>{{ q.batches.length ? 'Cierre final de la OC' : 'Cierre de taller' }}</h3>
                      @if (isJob() && canCloseWork()) {
                        <div class="row">
                          @if (q.workClose) {
                            <button class="btn btn-sm" (click)="openCloseWork()"><app-icon name="edit" /> Editar cierre</button>
                            @if (!q.tiresDelivered || q.batches.length) { <button class="btn btn-sm btn-ghost" (click)="reopenWork()">Reabrir</button> }
                            @if (!q.batches.length && !q.invoices.length) { <button class="btn btn-sm btn-ghost" (click)="closeToBatch()" title="El cliente enviará más neumáticos por esta OC: lo cerrado pasa a ser el avance N° 1 y la OC queda abierta">Convertir en avance</button> }
                          } @else {
                            @if (!q.batches.length) { <button class="btn btn-sm" (click)="openBatch()">Avance parcial</button> }
                            <button class="btn btn-sm btn-primary" (click)="openCloseWork()">{{ q.batches.length ? 'Cierre final' : 'Cerrar trabajo de taller' }}</button>
                          }
                        </div>
                      }
                    </div>
                    @if (q.workClose; as wc) {
                      <p class="small muted mt-1">Cerrado {{ formatDateTime(wc.doneAt) }}@if (wc.doneBy) { por {{ wc.doneBy.fullName }} }</p>
                      <div class="table-wrap mt-2">
                        <table class="table">
                          <thead><tr><th>Línea</th><th class="num">Cotizado</th><th class="num">Final</th><th class="num">Total final</th></tr></thead>
                          <tbody>
                            @for (l of q.lines; track l.id) {
                              <tr [class.changed]="l.finalQuantity !== l.quantity">
                                <td>{{ l.description }}</td>
                                <td class="num">{{ num(l.quantity) }}</td>
                                <td class="num strong">{{ num(l.finalQuantity ?? l.quantity) }}</td>
                                <td class="num">{{ clp(l.finalLineTotal ?? l.lineTotal) }}</td>
                              </tr>
                            }
                          </tbody>
                          <tfoot>
                            <tr><td colspan="3" class="num">Subtotal neto</td><td class="num strong">{{ clp(wc.finalSubtotal) }}</td></tr>
                            <tr><td colspan="3" class="num">IVA</td><td class="num">{{ clp(wc.finalTax) }}</td></tr>
                            <tr class="grand"><td colspan="3" class="num">Total a facturar</td><td class="num">{{ clp(wc.finalTotal) }}</td></tr>
                          </tfoot>
                        </table>
                      </div>
                      @if (wc.materials.length) {
                        <h4 class="mt-3">Materiales usados</h4>
                        <ul class="materials">
                          @for (m of wc.materials; track m.id) { <li>{{ m.description }} <strong>{{ num(m.quantity) }} {{ m.unit }}</strong></li> }
                        </ul>
                      }
                      @if (wc.notes) { <p class="pre-line small mt-2">{{ wc.notes }}</p> }
                    } @else {
                      @if (q.batches.length) {
                        <p class="small muted mt-1">Cuando el cliente no envíe más neumáticos (o se termine toda la OC), haz el cierre final con lo realmente ejecutado. Lo que no se hizo queda como saldo no ejecutado y el trabajo se completa al estar todo entregado y facturado.</p>
                      } @else {
                        <p class="small muted mt-1">Cuando el taller termine, registra aquí las cantidades finales (pueden llegar más o menos neumáticos) y los materiales usados. Eso fija el total a facturar.</p>
                        <p class="small muted mt-1">¿El cliente envió solo una parte? Registra un <strong>avance parcial</strong> con lo terminado para entregarlo y facturarlo, y sigue con el resto.</p>
                      }
                    }
                  </div>
                  @if (work(); as w) {
                    <h3>Movimientos de neumáticos</h3>
                    <app-movement-list [movements]="w.movements" [canDelete]="can(P.FieldWork) && q.status !== 'Completed'" (remove)="deleteMovement($event)" />
                    <h3 class="mt-4">Ruedas trabajadas ({{ w.wheelsDone }}@if (w.expectedWheels) { de {{ w.expectedWheels }} })</h3>
                    @if (q.tiresReceived && w.wheelsDone > q.tiresReceived) {
                      <p class="small text-danger mt-1">Hay {{ w.wheelsDone }} ruedas registradas y se recibieron {{ q.tiresReceived }} neumáticos. Si alguna se registró por error, elimínala.</p>
                    }
                    <div class="mt-2"><app-wheel-table [wheels]="w.wheels" [canDelete]="can(P.FieldWork) && q.status !== 'Completed'" (remove)="deleteWheel($event)" /></div>
                  } @else { <div class="skeleton" style="width: 60%"></div> }
                }
                @case ('schedule') {
                  @if (can(P.ScheduleManage) && q.status !== 'Completed') {
                    <button class="btn btn-sm" (click)="schedule()"><app-icon name="plus" /> Agendar</button>
                  }
                  @for (a of q.appointments; track a.id) {
                    <div class="appt">
                      <span class="appt-icon"><app-icon [name]="AT[a.type].icon" /></span>
                      <div class="grow">
                        <div class="row wrap"><strong>{{ AT[a.type].label }}</strong>
                          <span class="badge" [class]="AS[a.status].badge">{{ AS[a.status].label }}</span></div>
                        <div class="small muted">{{ formatDateTime(a.scheduledAt) }}@if (a.address) { · {{ a.address }} }@if (a.assignedTo) { · {{ a.assignedTo.fullName }} }</div>
                        @if (a.expectedTires) { <div class="xs muted">{{ a.expectedTires }} neumáticos esperados</div> }
                      </div>
                      @if (can(P.ScheduleManage) && (a.status === 'Scheduled' || a.status === 'Confirmed')) {
                        <button class="btn btn-ghost btn-sm" (click)="apptDialog().openEdit(a)"><app-icon name="edit" /></button>
                      }
                    </div>
                  } @empty {
                    <app-empty icon="calendar" title="Sin agendamientos" text="Agenda el retiro, la entrega o el trabajo en terreno." />
                  }
                }
                @case ('costs') {
                  <div class="row wrap between">
                    <p class="small muted grow">Insumos, fletes, mano de obra externa y otros costos del trabajo (valores netos), para valorizar la cotización.</p>
                    @if (canEditCosts() && !costEditing()) {
                      <button class="btn btn-sm" (click)="editCosts()"><app-icon name="edit" /> {{ q.expenses.length ? 'Editar gastos' : 'Agregar gastos' }}</button>
                    }
                  </div>
                  @if (costEditing()) {
                    <div class="table-wrap mt-2">
                      <table class="table cost-edit">
                        <thead><tr><th>Concepto</th><th class="num">Cantidad</th><th class="num">Valor unit. neto</th><th class="num">Total</th><th></th></tr></thead>
                        <tbody>
                          @for (e of costs; track $index) {
                            <tr>
                              <td><input class="input input-sm" [(ngModel)]="e.concept" maxlength="200" list="cost-concepts" placeholder="Ej.: Parches, válvulas, flete…" [attr.aria-label]="'Concepto ' + ($index + 1)" /></td>
                              <td class="num"><input class="input input-sm qty" type="number" min="0" step="any" [(ngModel)]="e.quantity" aria-label="Cantidad" /></td>
                              <td class="num"><input class="input input-sm money" type="number" min="0" [(ngModel)]="e.unitCost" aria-label="Valor unitario" /></td>
                              <td class="num nowrap strong">{{ clp(costLine(e)) }}</td>
                              <td><button class="btn btn-ghost btn-sm" (click)="costs.splice($index, 1)" aria-label="Quitar"><app-icon name="trash" [size]="14" /></button></td>
                            </tr>
                          }
                        </tbody>
                        <tfoot><tr class="grand"><td colspan="3" class="num">Total gastos</td><td class="num">{{ clp(costsDraftTotal()) }}</td><td></td></tr></tfoot>
                      </table>
                    </div>
                    <datalist id="cost-concepts">@for (s of costSuggestions(); track s) { <option [value]="s"></option> }</datalist>
                    <div class="row wrap mt-2">
                      <button class="btn btn-sm" (click)="costs.push({ concept: '', quantity: 1, unitCost: 0 })"><app-icon name="plus" /> Agregar concepto</button>
                      @if (q.workClose?.materials?.length) {
                        <button class="btn btn-sm btn-ghost" (click)="importMaterials()">Traer materiales del cierre de taller</button>
                      }
                    </div>
                    @if (costError()) { <div class="alert alert-danger mt-2">{{ costError() }}</div> }
                    <div class="row mt-4">
                      <button class="btn btn-primary" (click)="saveCosts()" [disabled]="busy()">Guardar gastos</button>
                      <button class="btn" (click)="costEditing.set(false)">Cancelar</button>
                    </div>
                  } @else if (q.expenses.length) {
                    <div class="table-wrap mt-2">
                      <table class="table">
                        <thead><tr><th>Concepto</th><th class="num">Cantidad</th><th class="num">Valor unit. neto</th><th class="num">Total</th></tr></thead>
                        <tbody>
                          @for (e of q.expenses; track e.id) {
                            <tr><td>{{ e.concept }}</td><td class="num">{{ num(e.quantity) }}</td><td class="num nowrap">{{ clp(e.unitCost) }}</td><td class="num nowrap strong">{{ clp(e.total) }}</td></tr>
                          }
                        </tbody>
                      </table>
                    </div>
                  } @else {
                    <app-empty icon="wallet" title="Sin gastos registrados" text="Registra lo que costó hacer el trabajo para conocer su margen." />
                  }
                  <div class="margin mt-4">
                    <div><span class="muted xs">{{ q.workClose ? 'Venta neta final' : 'Venta neta cotizada' }}</span><strong>{{ clp(margin().sale) }}</strong></div>
                    <div><span class="muted xs">Gastos</span><strong>{{ clp(margin().cost) }}</strong></div>
                    <div><span class="muted xs">Margen</span><strong [class.text-danger]="margin().profit < 0" [class.text-success]="margin().profit > 0">{{ clp(margin().profit) }}</strong></div>
                    <div><span class="muted xs">% margen</span><strong [class.text-danger]="margin().profit < 0">{{ margin().pct }}</strong></div>
                  </div>
                }
                @case ('invoice') {
                  @if (q.invoices.length) {
                    <div class="margin">
                      <div><span class="muted xs">Facturado (con IVA)</span><strong>{{ clp(billing().invoiced) }}</strong></div>
                      <div><span class="muted xs">Pagado</span><strong class="text-success">{{ clp(billing().paid) }}</strong></div>
                      <div><span class="muted xs">Saldo por cobrar</span><strong [class.text-warning]="billing().balance > 0">{{ clp(billing().balance) }}</strong></div>
                      <div><span class="muted xs">Trabajo cerrado</span><strong class="small">{{ formatDate(q.completedAt) }}</strong></div>
                    </div>
                    @if ((q.workClose || q.status === 'Completed') && billing().invoiced !== (q.workClose?.finalTotal ?? q.total)) {
                      <p class="small text-warning mt-2"><app-icon name="alert" [size]="14" /> Lo facturado difiere del total final del trabajo ({{ clp(q.workClose?.finalTotal ?? q.total) }}).</p>
                    }
                    @for (inv of q.invoices; track inv.id) {
                      <div class="inv">
                        <div class="inv-head">
                          <div class="grow">
                            <div class="row wrap"><strong>Factura N° {{ inv.number }}</strong>
                              @if (inv.batchNumber) { <span class="badge badge-violet">Avance N° {{ inv.batchNumber }}</span> }
                              <span class="badge" [class]="IS[invStatus(inv)].badge">{{ IS[invStatus(inv)].label }}</span></div>
                            <div class="small muted">Emitida {{ formatDate(inv.date) }}@if (inv.dueDate) { · vence {{ formatDate(inv.dueDate) }} }</div>
                          </div>
                          <div class="inv-amt">
                            <strong>{{ clp(inv.amount) }}</strong>
                            @if (inv.balance > 0) { <span class="xs muted">Saldo {{ clp(inv.balance) }}</span> }
                          </div>
                        </div>
                        @if (inv.paid > 0 && inv.balance > 0) { <div class="progress mt-2"><span [style.width.%]="(inv.paid / inv.amount) * 100"></span></div> }
                        @if (inv.notes) { <p class="small pre-line mt-2">{{ inv.notes }}</p> }
                        @if (inv.payments.length) {
                          <ul class="pays">
                            @for (p of inv.payments; track p.id) {
                              <li>
                                <app-icon name="check-circle" [size]="14" />
                                <span class="grow">{{ formatDate(p.date) }} · {{ methodLabel(p.method) }}@if (p.reference) { · {{ p.reference }} }
                                  @if (p.notes) { <span class="xs muted"> — {{ p.notes }}</span> }</span>
                                <strong class="nowrap">{{ clp(p.amount) }}</strong>
                                @if (can(P.PaymentsManage)) { <button class="btn btn-ghost btn-sm" (click)="deletePayment(inv.number, p)" aria-label="Eliminar pago"><app-icon name="trash" [size]="14" /></button> }
                              </li>
                            }
                          </ul>
                        }
                        <div class="row wrap mt-2">
                          @if (inv.fileUrl) { <a class="btn btn-sm btn-ghost" [href]="inv.fileUrl" target="_blank" rel="noopener"><app-icon name="note" /> PDF</a> }
                          @if (inv.balance > 0 && can(P.PaymentsManage)) {
                            <button class="btn btn-sm btn-primary" (click)="payDialog().open({ id: inv.id, number: inv.number, balance: inv.balance })"><app-icon name="wallet" /> Registrar pago</button>
                          }
                          @if (can(P.QuotesApprove)) {
                            <button class="btn btn-sm btn-ghost" (click)="openInvoice(inv)"><app-icon name="edit" /> Editar</button>
                            @if (!inv.payments.length) { <button class="btn btn-sm btn-ghost text-danger" (click)="removeTarget.set(inv)"><app-icon name="trash" /> Quitar</button> }
                          }
                        </div>
                      </div>
                    }
                    @if (can(P.QuotesApprove)) {
                      <button class="btn btn-sm mt-4" (click)="openInvoice()"><app-icon name="plus" /> Agregar otra factura</button>
                    }
                  } @else if (isJob()) {
                    <app-empty icon="note" title="Aún sin factura" [text]="q.stage === 'ToInvoice'
                        ? 'Emite la factura por el total final en tu sistema de facturación y adjunta el PDF aquí para cerrar el trabajo.'
                        : batchStats().uninvoiced.length
                          ? 'Factura cada avance parcial a medida que lo entregas. El trabajo se completa con el cierre final.'
                          : 'La factura es el último paso: primero se cierra el trabajo de taller (o un avance parcial) y se entregan los neumáticos.'">
                      @if (can(P.QuotesApprove) && q.stage === 'ToInvoice') { <button class="btn btn-primary" (click)="openInvoice()">Adjuntar factura</button> }
                      @else if (can(P.QuotesApprove) && batchStats().uninvoiced.length) {
                        <button class="btn btn-primary" (click)="openInvoice(undefined, batchStats().uninvoiced[0])">Facturar avance N° {{ batchStats().uninvoiced[0].number }}</button>
                      }
                    </app-empty>
                  } @else {
                    <app-empty icon="note" title="La factura se adjunta al trabajo aprobado" text="Primero aprueba la cotización." />
                  }
                }
                @case ('followup') {
                  @if (can(P.FollowUpsManage)) {
                    <button class="btn btn-sm" (click)="fu().openCreate({ kind: 'quote', id: q.id }, 'Llamar para confirmar aprobación')"><app-icon name="plus" /> Agendar seguimiento</button>
                  }
                  <div class="mt-2">
                    @for (f of q.followUps; track f.id) {
                      <app-followup-item [item]="f" [showRelated]="false" [showAssignee]="true" (complete)="fu().openComplete($event)" (edit)="fu().openEdit($event)" />
                    }
                  </div>
                  <h3 class="mt-4 mb-2">Historial</h3>
                  <app-timeline [target]="{ kind: 'quote', id: q.id }" [activities]="q.activities" [canAdd]="can(P.QuotesManage)" [showQuoteLinks]="false" (added)="reload()" />
                }
              }
            </div>
          </div>

          <aside class="stack">
            <div class="card">
              <div class="card-header"><h3>Cliente</h3></div>
              <div class="card-body stack small">
                <a class="strong" [routerLink]="['/crm/clients', q.client.id]">{{ q.client.name }}</a>
                @if (q.client.taxId) { <span>RUT {{ q.client.taxId }}</span> }
                @if (q.client.address) { <span class="row"><app-icon name="map-pin" [size]="14" /> {{ q.client.address }}{{ q.client.city ? ', ' + q.client.city : '' }}</span> }
                @if (q.contact; as k) {
                  <div class="contact">
                    <strong>{{ k.fullName }}</strong> <span class="muted">{{ k.position }}</span>
                    @if (k.phone) { <a [href]="'tel:' + k.phone" class="row"><app-icon name="phone" [size]="14" /> {{ k.phone }}</a> }
                    @if (k.email) { <a [href]="'mailto:' + k.email" class="row"><app-icon name="mail" [size]="14" /> {{ k.email }}</a> }
                  </div>
                }
              </div>
            </div>
            @if (q.acceptance; as acc) {
              <div class="card">
                <div class="card-header row between"><h3>Aceptación</h3>
                  @if (isJob() && can(P.QuotesApprove)) { <button class="btn btn-ghost btn-sm" (click)="openAccept()"><app-icon name="edit" /></button> }
                </div>
                <div class="card-body">
                  <dl class="dl small">
                    <dt>Modalidad</dt><dd>{{ FM[acc.fulfillment].label }}</dd>
                    <dt>Documento</dt><dd>@if (acc.docType) { {{ acc.docType }} N° <strong>{{ acc.docNumber }}</strong> } @else { <span class="muted">No requerido</span> }</dd>
                    @if (acc.fileUrl) { <dt>Archivo</dt><dd><a [href]="acc.fileUrl" target="_blank" rel="noopener"><app-icon name="note" [size]="14" /> {{ acc.fileName }}</a></dd> }
                  </dl>
                </div>
              </div>
            }
            <div class="card">
              <div class="card-header"><h3>Fechas</h3></div>
              <div class="card-body">
                <dl class="dl small">
                  <dt>Responsable</dt><dd>{{ q.owner?.fullName || '—' }}</dd>
                  <dt>Enviada</dt><dd>{{ formatDate(q.sentAt) }}</dd>
                  <dt>Aprobada</dt><dd>{{ formatDate(q.approvedAt) }}</dd>
                  <dt>Taller cerrado</dt><dd>{{ formatDate(q.workClose?.doneAt) }}</dd>
                  <dt>Completada</dt><dd>{{ formatDate(q.completedAt) }}</dd>
                </dl>
              </div>
            </div>
          </aside>
        </div>
      } @else {
        <div class="card card-body"><div class="skeleton" style="width: 30%; height: 24px"></div><div class="skeleton mt-3" style="width: 60%"></div></div>
      }
    </div>

    <app-followup-dialogs (changed)="reload()" />
    <app-appointment-dialog (saved)="reload()" />

    <app-dialog [open]="!!pending()" (closed)="pending.set(null)" [width]="460" [title]="pendingTitle()">
      <div class="field">
        @if (reasonRequired()) {
          <label for="st-comment" class="required">{{ pending() === 'Rejected' ? '¿Por qué la rechazó el cliente?' : 'Motivo de la anulación' }}</label>
        } @else {
          <label for="st-comment">Comentario (opcional)</label>
        }
        <textarea id="st-comment" class="textarea" [(ngModel)]="comment"
          [placeholder]="pending() === 'Rejected' ? 'Ej: eligió otro proveedor, precio sobre su presupuesto, postergó la compra…' : 'Agrega contexto para el equipo'"></textarea>
      </div>
      <div dialog-footer>
        <button class="btn" (click)="pending.set(null)">Cancelar</button>
        <button class="btn btn-primary" (click)="changeStatus()" [disabled]="busy() || (reasonRequired() && !comment.trim())">Confirmar</button>
      </div>
    </app-dialog>

    <app-dialog [open]="acceptOpen()" (closed)="acceptOpen.set(false)" [width]="520"
      [title]="isJob() ? 'Datos de aceptación' : 'Cotización aceptada'"
      subtitle="Cómo llegan los neumáticos al taller y el documento que el cliente exige para comenzar.">
      @if (accError()) { <div class="alert alert-danger mb">{{ accError() }}</div> }
      <span class="label">¿Cómo llegan los neumáticos?</span>
      <div class="modes">
        @for (m of modes; track m) {
          <button type="button" class="mode" [class.active]="accMode === m" (click)="accMode = m">
            <strong>{{ FM[m].label }}</strong><span class="xs muted">{{ FM[m].hint }}</span>
          </button>
        }
      </div>
      <div class="grid-2 mt-4">
        <div class="field">
          <label for="acc-type">Documento del cliente</label>
          <select id="acc-type" class="select" [(ngModel)]="accDocType">
            <option [ngValue]="null">No requiere documento</option>
            @for (t of docTypes; track t) { <option [ngValue]="t">{{ t }}</option> }
          </select>
        </div>
        <div class="field">
          <label for="acc-n" [class.required]="!!accDocType">N° de documento</label>
          <input id="acc-n" class="input" [(ngModel)]="accDocNumber" [disabled]="!accDocType" placeholder="Ej: 4500012345" />
        </div>
        @if (accDocType) {
          <div class="field span-2">
            <label for="acc-f">Archivo del documento</label>
            <input id="acc-f" type="file" accept="application/pdf,image/jpeg,image/png" class="input file" (change)="accFile = $any($event.target).files?.[0] ?? null" />
            <span class="hint">Opcional. PDF o foto, máximo 15 MB.@if (q()?.acceptance?.fileName) { Actual: {{ q()?.acceptance?.fileName }} }</span>
          </div>
        }
        @if (!isJob()) {
          <div class="field span-2">
            <label for="acc-c">Comentario (opcional)</label>
            <input id="acc-c" class="input" [(ngModel)]="comment" placeholder="Ej: aprobada por correo de Ricardo Soto" />
          </div>
        }
      </div>
      <div dialog-footer>
        <button class="btn" (click)="acceptOpen.set(false)">Cancelar</button>
        <button class="btn btn-primary" (click)="saveAccept()" [disabled]="busy()">{{ isJob() ? 'Guardar' : 'Aceptar y comenzar trabajo' }}</button>
      </div>
    </app-dialog>

    <app-dialog [open]="closeOpen()" (closed)="closeOpen.set(false)" [width]="680"
      [title]="closeMode() === 'batch' ? (batchEditing() ? 'Avance parcial N° ' + batchEditing()!.number : 'Avance parcial N° ' + ((q()?.batches?.length ?? 0) + 1)) : q()?.batches?.length ? 'Cierre final de la OC' : 'Cierre de taller'"
      [subtitle]="closeMode() === 'batch' ? 'Lo terminado en este lote, a los precios de la OC. Esos neumáticos se pueden entregar y facturar; el resto sigue pendiente.'
        : q()?.batches?.length ? 'Total realmente ejecutado de la OC (incluye los avances). Lo que no se hizo queda como saldo no ejecutado.'
        : 'Cantidades realmente trabajadas y materiales usados. Con esto queda el total a facturar.'">
      @if (closeError()) { <div class="alert alert-danger mb">{{ closeError() }}</div> }
      @if (q(); as q) {
        <p class="small muted">Neumáticos recibidos: <strong>{{ q.tiresReceived }}</strong> · ruedas registradas: <strong>{{ q.wheelsDone }}</strong>@if (q.expectedWheels) { · cotizadas: <strong>{{ q.expectedWheels }}</strong> }</p>
        <div class="table-wrap mt-2">
          <table class="table">
            <thead><tr><th>Línea</th><th class="num">Cotizado</th>@if (q.batches.length) { <th class="num">{{ closeMode() === 'batch' ? 'Otros avances' : 'En avances' }}</th> }
              <th class="num" style="width: 110px">{{ closeMode() === 'batch' ? 'Este avance' : 'Final' }}</th><th class="num">Total</th></tr></thead>
            <tbody>
              @for (l of q.lines; track l.id) {
                <tr>
                  <td>{{ l.description }}</td>
                  <td class="num">{{ num(l.quantity) }}</td>
                  @if (q.batches.length) { <td class="num muted">{{ num(batchedQty(l.id!)) }}</td> }
                  <td class="num"><input type="number" min="0" step="any" class="input input-sm num" [(ngModel)]="finalQty[l.id!]" [attr.aria-label]="'Cantidad final de ' + l.description" /></td>
                  <td class="num nowrap">{{ clp(lineFinal(l)) }}</td>
                </tr>
              }
            </tbody>
            <tfoot>
              <tr class="grand"><td [attr.colspan]="q.batches.length ? 4 : 3" class="num">{{ closeMode() === 'batch' ? 'Total del avance con IVA' : 'Total final con IVA' }}</td><td class="num">{{ clp(finalPreview()) }}</td></tr>
            </tfoot>
          </table>
        </div>
        @if (closeMode() === 'final' && finalPreview() !== q.total) { <p class="xs muted num">Cotizado: {{ clp(q.total) }}@if (finalPreview() < q.total) { · saldo no ejecutado {{ clp(q.total - finalPreview()) }} }</p> }

        <span class="label mt-4">Materiales usados</span>
        @for (m of materials; track $index) {
          <div class="mat-row">
            <input class="input" [(ngModel)]="m.description" placeholder="Ej: Sellante KIMCO" list="mat-list" aria-label="Material" />
            <input type="number" min="0" step="any" class="input num" [(ngModel)]="m.quantity" aria-label="Cantidad" />
            <input class="input" [(ngModel)]="m.unit" placeholder="L, ml, un" aria-label="Unidad" />
            <button class="btn btn-ghost btn-icon" (click)="materials.splice($index, 1)" aria-label="Quitar material"><app-icon name="x" /></button>
          </div>
        }
        <datalist id="mat-list">@for (n of materialSuggestions(); track n) { <option [value]="n"></option> }</datalist>
        <button class="btn btn-sm mt-2" (click)="materials.push({ description: '', quantity: 1, unit: null })"><app-icon name="plus" /> Agregar material</button>

        <div class="field mt-4">
          <label for="cw-notes">Observaciones del trabajo</label>
          <textarea id="cw-notes" class="textarea" rows="2" [(ngModel)]="closeNotes" placeholder="Neumáticos con daño, ruedas no tratadas, documentación entregada…"></textarea>
        </div>
      }
      <div dialog-footer>
        <button class="btn" (click)="closeOpen.set(false)">Cancelar</button>
        <button class="btn btn-primary" (click)="saveCloseWork()" [disabled]="busy()">{{ closeMode() === 'batch' ? (batchEditing() ? 'Guardar avance' : 'Registrar avance') : q()?.workClose ? 'Guardar cambios' : q()?.batches?.length ? 'Hacer cierre final' : 'Cerrar trabajo' }}</button>
      </div>
    </app-dialog>

    <app-dialog [open]="invoiceOpen()" (closed)="invoiceOpen.set(false)" [title]="invEditing() ? 'Factura N° ' + invEditing()!.number : 'Registrar factura'" [width]="500"
      [subtitle]="invEditing() ? 'Corrige los datos de la factura.' : invBatch ? 'Factura de un avance parcial: el trabajo sigue en curso hasta el cierre final.' : q()?.invoices?.length ? 'Factura adicional del trabajo (facturación parcial o complementaria).' : 'Ingresa la factura emitida en tu sistema de facturación. Al guardarla, el trabajo queda completado.'">
      @if (invError()) { <div class="alert alert-danger mb">{{ invError() }}</div> }
      @if (q(); as q) {
        @if (!q.invoices.length && !invBatch) {
        <ul class="checklist">
          <li class="ok"><app-icon name="check" [size]="14" /> Documento del cliente:
            {{ q.acceptance?.docType ? q.acceptance?.docType + ' N° ' + q.acceptance?.docNumber : 'no requerido' }}</li>
          <li [class.ok]="!!q.workClose"><app-icon [name]="q.workClose ? 'check' : 'alert'" [size]="14" /> Trabajo de taller cerrado
            @if (q.workClose) { · total final {{ clp(q.workClose.finalTotal) }} }</li>
          <li [class.ok]="q.tiresWithKimco === 0"><app-icon [name]="q.tiresWithKimco === 0 ? 'check' : 'alert'" [size]="14" />
            Neumáticos entregados ({{ q.tiresDelivered }} de {{ q.tiresReceived }})</li>
          <li [class.ok]="!!invFile"><app-icon [name]="invFile ? 'check' : 'alert'" [size]="14" /> PDF de la factura electrónica</li>
        </ul>
        }
      }
      <div class="grid-2">
        @if (q()?.batches?.length) {
          <div class="field span-2">
            <label for="inv-b">Avance que factura</label>
            <select id="inv-b" class="input" [(ngModel)]="invBatch" (ngModelChange)="onInvoiceBatch($event)">
              <option [ngValue]="null">{{ q()?.stage === 'ToInvoice' || q()?.status === 'Completed' ? 'Saldo / total del trabajo (sin avance)' : 'Sin avance' }}</option>
              @for (b of q()!.batches; track b.id) {
                @if (!b.invoiceId || b.id === invEditing()?.batchId) { <option [ngValue]="b.id">Avance N° {{ b.number }} · {{ clp(b.total) }}</option> }
              }
            </select>
          </div>
        }
        <div class="field"><label for="inv-n" class="required">N° factura</label><input id="inv-n" class="input" [(ngModel)]="invNumber" /></div>
        <div class="field"><label for="inv-d" class="required">Fecha de emisión</label><input id="inv-d" type="date" class="input" [(ngModel)]="invDate" /></div>
        <div class="field span-2">
          <label for="inv-a" class="required">Monto total facturado (con IVA)</label>
          <input id="inv-a" type="number" min="0" class="input" [(ngModel)]="invAmount" />
          <span class="hint">@if (batchOf(invBatch); as b) { Total del avance N° {{ b.number }}: {{ clp(b.total) }} · }Total final del trabajo: {{ clp(q()?.workClose?.finalTotal ?? q()?.total) }}@if (billing().invoiced && !invEditing()) { · ya facturado {{ clp(billing().invoiced) }} }</span>
        </div>
        <div class="field"><label for="inv-v">Vencimiento</label><input id="inv-v" type="date" class="input" [(ngModel)]="invDue" /></div>
        <div class="field"><label>&nbsp;</label>
          <div class="row wrap">@for (d of [30, 45, 60]; track d) { <button type="button" class="btn btn-sm btn-ghost" (click)="setDue(d)">{{ d }} días</button> }</div>
        </div>
        <div class="field span-2">
          <label for="inv-f" [class.required]="!invEditing()?.fileUrl">PDF de la factura electrónica</label>
          <input id="inv-f" type="file" accept="application/pdf,image/jpeg,image/png" class="input file" (change)="invFile = $any($event.target).files?.[0] ?? null" />
          <span class="hint">Máximo 15 MB.@if (invEditing()?.fileName) { Actual: {{ invEditing()?.fileName }} (súbelo de nuevo solo para reemplazarlo). }</span>
        </div>
        <div class="field span-2"><label for="inv-o">Notas</label><textarea id="inv-o" class="input" rows="2" maxlength="1000" [(ngModel)]="invNotes" placeholder="Ej.: factura parcial, OC asociada…"></textarea></div>
      </div>
      <div dialog-footer>
        <button class="btn" (click)="invoiceOpen.set(false)">Cancelar</button>
        <button class="btn btn-primary" (click)="saveInvoice()" [disabled]="busy()">{{ invEditing() ? 'Guardar cambios' : invBatch ? 'Registrar factura del avance' : q()?.invoices?.length ? 'Agregar factura' : 'Guardar y completar' }}</button>
      </div>
    </app-dialog>

    <app-dialog [open]="!!removeTarget()" (closed)="removeTarget.set(null)" [title]="'¿Quitar la factura N° ' + (removeTarget()?.number ?? '') + '?'" [width]="420"
      [subtitle]="(q()?.invoices?.length ?? 0) > 1 ? 'Se quita del trabajo. El archivo se conserva en el historial.' : 'Es la única factura: el trabajo vuelve a quedar en curso. El archivo se conserva en el historial.'">
      <div dialog-footer>
        <button class="btn" (click)="removeTarget.set(null)">Cancelar</button>
        <button class="btn btn-danger" (click)="removeInvoice()">Quitar factura</button>
      </div>
    </app-dialog>

    <app-payment-dialog (saved)="reload()" />

    <app-dialog [open]="confirmDelete()" (closed)="confirmDelete.set(false)" title="¿Eliminar este borrador?" [width]="420"
      subtitle="Se elimina la cotización y su historial. Esta acción no se puede deshacer.">
      <div dialog-footer>
        <button class="btn" (click)="confirmDelete.set(false)">Cancelar</button>
        <button class="btn btn-danger" (click)="remove()">Eliminar</button>
      </div>
    </app-dialog>
  `,
  styles: `
    .back { display: inline-flex; align-items: center; gap: 6px; color: var(--text-3); margin-bottom: 14px; font-size: 13px; }
    .wrap { flex-wrap: wrap; }
    .mb { margin-bottom: 16px; }
    .mb-2 { margin-bottom: 8px; }
    .num { text-align: right; }
    tfoot td { border-bottom: 0; padding-top: 6px; padding-bottom: 6px; }
    tfoot .grand td { font-size: 16px; font-weight: 700; border-top: 2px solid var(--border); }
    .kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 1px; background: var(--border); border: 1px solid var(--border); border-radius: var(--radius-lg); overflow: hidden; margin-bottom: 16px; }
    .kpi { background: var(--surface); padding: 12px 16px; display: flex; flex-direction: column; gap: 4px; min-width: 0; }
    .kpi strong { font-size: 18px; }
    .kpi small { font-size: 13px; color: var(--text-3); font-weight: 500; }
    .progress { height: 6px; border-radius: 999px; background: var(--neutral-bg); overflow: hidden; }
    .progress span { display: block; height: 100%; background: var(--success); }
    .more { position: relative; }
    .menu { position: absolute; right: 0; top: calc(100% + 4px); background: var(--surface); border: 1px solid var(--border); border-radius: 10px; box-shadow: var(--shadow-lg); padding: 6px; z-index: 10; min-width: 220px; }
    .menu button { display: block; width: 100%; text-align: left; padding: 8px 10px; border: 0; background: none; border-radius: 6px; cursor: pointer; }
    .menu button:hover { background: var(--surface-hover); }
    .menu .danger { color: var(--danger); }
    .appt { display: flex; gap: 12px; padding: 12px 0; border-bottom: 1px solid var(--border); align-items: flex-start; }
    .appt:last-child { border-bottom: 0; }
    .appt-icon { width: 32px; height: 32px; border-radius: 8px; background: var(--brand-50); color: var(--brand-600); display: grid; place-items: center; flex-shrink: 0; }
    .grow { flex: 1; min-width: 0; }
    .contact { display: flex; flex-direction: column; gap: 4px; padding-top: 8px; border-top: 1px solid var(--border); }
    .file { padding-top: 6px; }
    .between { justify-content: space-between; }
    .flow { padding: 14px 16px; }
    .steps { display: flex; gap: 6px; list-style: none; margin: 0 0 12px; padding: 0; flex-wrap: wrap; }
    .steps li { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--text-3); padding-right: 14px; position: relative; }
    .steps li:not(:last-child)::after { content: ''; width: 18px; height: 1px; background: var(--border); margin-left: 6px; }
    .steps .dot { width: 22px; height: 22px; border-radius: 50%; display: grid; place-items: center; font-size: 11px; font-weight: 700;
      background: var(--neutral-bg); color: var(--text-3); flex-shrink: 0; }
    .steps li.done { color: var(--text-2); }
    .steps li.done .dot { background: var(--success-bg); color: var(--success); }
    .steps li.current { color: var(--text); font-weight: 600; }
    .steps li.current .dot { background: var(--brand-600); color: #fff; }
    .next { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; padding-top: 12px; border-top: 1px solid var(--border); }
    .next p { margin: 0; color: var(--text-2); }
    .partial { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; margin-top: 12px; padding-top: 12px; border-top: 1px dashed var(--border); }
    .partial .progress { max-width: 420px; }
    .close-box { border: 1px solid var(--border); border-radius: 10px; padding: 12px 14px; margin-bottom: 18px; }
    tr.changed td { background: var(--warning-bg); }
    .materials { margin: 6px 0 0; padding-left: 18px; line-height: 1.8; }
    .mat-row { display: grid; grid-template-columns: 1fr 90px 80px auto; gap: 6px; margin-top: 6px; }
    .input-sm { height: 32px; padding: 0 8px; }
    .modes { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 6px; }
    .mode { display: flex; flex-direction: column; gap: 2px; text-align: left; padding: 12px; border: 1px solid var(--border); border-radius: 10px; background: var(--surface); cursor: pointer; }
    .mode.active { border-color: var(--brand-600); background: var(--brand-50); box-shadow: 0 0 0 1px var(--brand-600); }
    .checklist { list-style: none; padding: 10px 12px; margin: 0 0 14px; background: var(--neutral-bg); border-radius: 10px; font-size: 13px; line-height: 1.9; }
    .checklist li { color: var(--warning); display: flex; gap: 6px; align-items: center; }
    .checklist li.ok { color: var(--text-2); }
    .checklist li.ok app-icon { color: var(--success); }
    .margin { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 1px; background: var(--border); border: 1px solid var(--border); border-radius: 10px; overflow: hidden; }
    .margin > div { background: var(--surface); padding: 10px 12px; display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .inv { border: 1px solid var(--border); border-radius: 10px; padding: 12px 14px; margin-top: 12px; }
    .inv-head { display: flex; gap: 12px; align-items: flex-start; }
    .inv-amt { display: flex; flex-direction: column; align-items: flex-end; gap: 2px; }
    .inv-amt strong { font-size: 16px; }
    .pays { list-style: none; margin: 10px 0 0; padding: 8px 0 0; border-top: 1px dashed var(--border); font-size: 13px; }
    .pays li { display: flex; gap: 8px; align-items: center; padding: 3px 0; }
    .pays li > app-icon { color: var(--success); flex-shrink: 0; }
    .cost-edit td { padding-top: 4px; padding-bottom: 4px; vertical-align: middle; }
    .cost-edit .qty { width: 80px; text-align: right; }
    .cost-edit .money { width: 120px; text-align: right; }
    @media (max-width: 560px) { .margin { grid-template-columns: repeat(2, minmax(0, 1fr)); } .cost-edit .money { width: 90px; } .cost-edit .qty { width: 60px; } }
    @media (max-width: 560px) { .modes { grid-template-columns: 1fr; } .mat-row { grid-template-columns: 1fr 70px 60px auto; } }
    @media (max-width: 720px) { .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  `,
})
export class QuoteDetailPage {
  readonly id = input.required<string>();
  /** ?tab=invoice|costs|work… opens that tab (e.g. from the payments module). */
  readonly tabParam = input<string | undefined>(undefined, { alias: 'tab' });

  private api = inject(QuotesApi);
  private workApi = inject(WorkApi);
  private productsApi = inject(ProductsApi);
  private paymentsApi = inject(PaymentsApi);
  private router = inject(Router);
  private toast = inject(ToastService);
  private auth = inject(AuthService);
  protected fu = viewChild.required(FollowUpDialogs);
  protected apptDialog = viewChild.required(AppointmentDialog);
  protected payDialog = viewChild.required(PaymentDialog);

  protected P = Perm;
  protected ST = QUOTE_STATUS;
  protected AT = APPOINTMENT_TYPE;
  protected AS = APPOINTMENT_STATUS;
  protected UNIT = PRODUCT_UNIT;
  protected clp = clp;
  protected num = num;
  protected formatDate = formatDate;
  protected formatDateTime = formatDateTime;
  protected relativeDay = relativeDay;
  protected can = (p: string) => this.auth.can(p);
  protected IS = INVOICE_STATUS;
  protected invStatus = invoiceStatus;
  protected methodLabel = paymentMethodLabel;

  protected q = signal<QuoteDetail | null>(null);
  protected work = signal<JobWork | null>(null);
  protected tab = signal<Tab>('detail');
  protected moreOpen = signal(false);
  protected busy = signal(false);
  protected editable = computed(() => this.q()?.status === 'Draft' || this.q()?.status === 'Sent');
  protected isJob = computed(() => this.q()?.status === 'Approved' || this.q()?.status === 'InProgress');
  protected wheelPct = computed(() => {
    const q = this.q();
    return q && q.expectedWheels ? Math.min(100, Math.round((q.wheelsDone / q.expectedWheels) * 100)) : 0;
  });
  protected nextAppointment = computed(() =>
    this.q()?.appointments.find((a) => a.status === 'Scheduled' || a.status === 'Confirmed') ?? null);

  protected JS = JOB_STAGE;
  protected FM = FULFILLMENT;
  protected modes: FulfillmentMode[] = ['Pickup', 'DropOff'];
  protected docTypes = CUSTOMER_DOC_TYPES;
  protected steps = computed(() => jobSteps(this.q()?.acceptance?.fulfillment));
  protected stepDone = (s: JobStage) => {
    const cur = this.q()?.stage;
    return !!cur && STAGE_ORDER.indexOf(cur) > STAGE_ORDER.indexOf(s);
  };
  protected canCloseWork = () => this.can(Perm.QuotesManage) || this.can(Perm.FieldWork);
  protected pendingAppt = (type: AppointmentType) =>
    this.q()?.appointments.find((a) => a.type === type && (a.status === 'Scheduled' || a.status === 'Confirmed')) ?? null;
  protected nextText = computed(() => {
    const q = this.q();
    if (!q?.stage) return '';
    const pickup = this.pendingAppt('Pickup');
    const delivery = this.pendingAppt('Delivery');
    if (q.stage === 'ToPickUp' && pickup)
      return `Retiro agendado ${relativeDay(pickup.scheduledAt).toLowerCase()} ${formatTime(pickup.scheduledAt)}${pickup.assignedTo ? ' con ' + pickup.assignedTo.fullName : ''}. Se registra desde la app de terreno.`;
    if (q.stage === 'ReadyToDeliver' && q.acceptance?.fulfillment !== 'DropOff' && delivery)
      return `Entrega agendada ${relativeDay(delivery.scheduledAt).toLowerCase()} ${formatTime(delivery.scheduledAt)}${delivery.assignedTo ? ' con ' + delivery.assignedTo.fullName : ''}. Se registra desde la app de terreno.`;
    if (q.stage === 'ReadyToDeliver' && q.acceptance?.fulfillment === 'DropOff')
      return 'Trabajo terminado. Avisa al cliente que puede retirar sus neumáticos y registra el retiro con conteo y fotos.';
    if (q.stage === 'InWorkshop' && q.tiresReceived && q.expectedWheels && q.tiresReceived !== q.expectedWheels)
      return `${JOB_STAGE.InWorkshop.erp} Ingresaron ${q.tiresReceived} neumáticos y se cotizaron ${q.expectedWheels}: ajusta las cantidades al cerrar.`;
    return JOB_STAGE[q.stage].erp;
  });

  protected pending = signal<QuoteStatus | null>(null);
  protected comment = '';
  protected reasonRequired = computed(() => this.pending() === 'Rejected' || this.pending() === 'Cancelled');

  protected acceptOpen = signal(false);
  protected accError = signal('');
  protected accMode: FulfillmentMode = 'Pickup';
  protected accDocType: string | null = null;
  protected accDocNumber = '';
  protected accFile: File | null = null;

  protected closeOpen = signal(false);
  /** The close dialog serves the final workshop close and the partial deliveries (avances). */
  protected closeMode = signal<'final' | 'batch'>('final');
  protected batchEditing = signal<WorkBatch | null>(null);
  protected batchStats = computed(() => {
    const q = this.q();
    const b = q?.batches ?? [];
    const wheels = b.reduce((s, x) => s + x.wheels, 0);
    const total = b.reduce((s, x) => s + x.total, 0);
    const delivered = q?.tiresDelivered ?? 0;
    const held = q?.tiresWithKimco ?? 0;
    return {
      count: b.length, wheels, total,
      uninvoiced: b.filter((x) => !x.invoiceId),
      // Tires of closed batches not handed back yet (all held tires when the batches carry no wheel lines).
      deliverable: Math.max(0, wheels ? Math.min(wheels - delivered, held) : held),
      unbatched: Math.max(0, (q?.wheelsDone ?? 0) - b.reduce((s, x) => s + x.wheelRecords, 0)),
      pct: q?.total ? Math.min(100, Math.round((total / q.total) * 100)) : 0,
    };
  });
  /** Job running in batches and not finally closed yet. */
  protected partial = computed(() => {
    const q = this.q();
    return q && q.batches.length && !q.workClose && this.isJob() ? this.batchStats() : null;
  });
  protected batchedQty = (lineId: string) => (this.q()?.batches ?? [])
    .filter((b) => b.id !== this.batchEditing()?.id)
    .reduce((s, b) => s + (b.lines.find((l) => l.quoteLineId === lineId)?.quantity ?? 0), 0);
  protected closeError = signal('');
  protected finalQty: Record<string, number> = {};
  protected materials: QuoteMaterial[] = [];
  protected closeNotes = '';
  protected materialSuggestions = signal<string[]>([]);
  protected pendingTitle = computed(() => {
    const s = this.pending();
    return s === 'Approved' ? '¿Aprobar la cotización?' : s === 'Sent' ? 'Marcar como enviada'
      : s === 'Rejected' ? 'Marcar como rechazada' : s === 'Cancelled' ? '¿Anular la cotización?' : 'Reabrir como borrador';
  });

  protected invoiceOpen = signal(false);
  protected invEditing = signal<Invoice | null>(null);
  protected invError = signal('');
  protected invNumber = '';
  protected invDate = toDateInput(new Date());
  protected invDue = '';
  protected invAmount: number | null = null;
  protected invNotes = '';
  protected invBatch: string | null = null;
  protected batchOf = (id: string | null) => (id ? this.q()?.batches.find((b) => b.id === id) ?? null : null);
  protected invFile: File | null = null;
  protected removeTarget = signal<Invoice | null>(null);
  protected billing = computed(() => {
    const inv = this.q()?.invoices ?? [];
    const invoiced = inv.reduce((s, i) => s + i.amount, 0);
    const paid = inv.reduce((s, i) => s + i.paid, 0);
    return { invoiced, paid, balance: invoiced - paid };
  });

  protected costEditing = signal(false);
  protected costError = signal('');
  protected costs: Expense[] = [];
  protected costSuggestions = signal<string[]>([]);
  protected canEditCosts = computed(() => {
    const st = this.q()?.status;
    return this.can(Perm.QuotesManage) && st !== 'Rejected' && st !== 'Cancelled';
  });
  protected margin = computed(() => {
    const q = this.q();
    const sale = q ? (q.workClose?.finalSubtotal ?? q.subtotal) : 0;
    const cost = (q?.expenses ?? []).reduce((s, e) => s + (e.total ?? 0), 0);
    const profit = sale - cost;
    return { sale, cost, profit, pct: sale ? `${Math.round((profit / sale) * 1000) / 10}%` : '—' };
  });
  protected confirmDelete = signal(false);

  constructor() {
    effect(() => {
      this.id();
      const t = this.tabParam();
      if (t && ['detail', 'work', 'schedule', 'costs', 'invoice', 'followup'].includes(t)) this.tab.set(t as Tab);
      this.q.set(null);
      this.work.set(null);
      this.reload();
    });
  }

  protected reload() {
    this.api.get(this.id()).subscribe({
      next: (q) => {
        this.q.set(q);
        if (this.tab() === 'work') this.loadWork();
      },
      error: (e) => {
        this.toast.error(errorMessage(e, 'No se encontró la cotización.'));
        this.router.navigate(['/ventas/cotizaciones']);
      },
    });
  }

  protected openWork() {
    this.tab.set('work');
    this.loadWork();
  }

  private loadWork() {
    this.workApi.work(this.id()).subscribe((w) => this.work.set(w));
  }

  protected ask(s: QuoteStatus) {
    this.moreOpen.set(false);
    this.comment = '';
    this.pending.set(s);
  }

  protected changeStatus() {
    const s = this.pending();
    if (!s) return;
    this.busy.set(true);
    this.api.changeStatus(this.id(), s, this.comment.trim() || null).subscribe({
      next: () => {
        this.busy.set(false);
        this.pending.set(null);
        this.toast.success(`Cotización ${QUOTE_STATUS[s].label.toLowerCase()}.`);
        this.reload();
      },
      error: (e) => {
        this.busy.set(false);
        this.toast.error(errorMessage(e));
      },
    });
  }

  protected openAccept() {
    const q = this.q();
    if (!q) return;
    this.moreOpen.set(false);
    this.accMode = q.acceptance?.fulfillment ?? 'Pickup';
    this.accDocType = q.acceptance?.docType ?? null;
    this.accDocNumber = q.acceptance?.docNumber ?? '';
    this.accFile = null;
    this.comment = '';
    this.accError.set('');
    this.acceptOpen.set(true);
  }

  protected saveAccept() {
    if (this.accDocType && !this.accDocNumber.trim()) return this.accError.set(`Ingresa el número de ${this.accDocType}.`);
    const wasJob = this.isJob();
    this.busy.set(true);
    this.api.accept(this.id(), this.accMode, this.accDocType, this.accDocType ? this.accDocNumber.trim() : null,
      this.comment.trim() || null, this.accDocType ? this.accFile : null).subscribe({
      next: () => {
        this.busy.set(false);
        this.acceptOpen.set(false);
        this.toast.success(wasJob ? 'Datos de aceptación actualizados.' : 'Cotización aceptada: el trabajo comenzó.');
        this.reload();
      },
      error: (e) => {
        this.busy.set(false);
        this.accError.set(errorMessage(e));
      },
    });
  }

  protected openBatch(b?: WorkBatch) {
    const q = this.q();
    if (!q) return;
    this.closeMode.set('batch');
    this.batchEditing.set(b ?? null);
    // New batch: suggest the registered wheels not in a batch yet for the (single) wheel line; the rest starts at 0.
    const wheelLines = q.lines.filter((l) => (l.wheels ?? 0) > 0);
    const unbatched = this.batchStats().unbatched;
    this.finalQty = {};
    for (const l of q.lines) {
      const perUnit = l.wheels && l.quantity ? l.wheels / l.quantity : 0;
      const suggested = !b && wheelLines.length === 1 && l === wheelLines[0] && perUnit && unbatched
        ? Math.round((unbatched / perUnit) * 100) / 100 : 0;
      this.finalQty[l.id!] = b?.lines.find((x) => x.quoteLineId === l.id)?.quantity ?? suggested;
    }
    this.materials = (b?.materials ?? []).map((m) => ({ ...m }));
    this.closeNotes = b?.notes ?? '';
    this.closeError.set('');
    this.productsApi.list().subscribe((ps) => this.materialSuggestions.set(ps.filter((p) => !p.countsWheels).map((p) => p.name)));
    this.closeOpen.set(true);
  }

  protected deleteBatch(b: WorkBatch) {
    if (!confirm(`¿Eliminar el avance parcial N° ${b.number}? Sus ruedas vuelven a quedar sin avance.`)) return;
    this.api.deleteBatch(b.id).subscribe({
      next: () => {
        this.toast.success(`Avance N° ${b.number} eliminado.`);
        this.reload();
      },
      error: (e) => this.toast.error(errorMessage(e)),
    });
  }

  protected openCloseWork() {
    const q = this.q();
    if (!q) return;
    this.closeMode.set('final');
    this.batchEditing.set(null);
    // Suggest the wheels actually registered for the (single) wheel line; everything else starts at the quoted quantity.
    const wheelLines = q.lines.filter((l) => (l.wheels ?? 0) > 0);
    this.finalQty = {};
    for (const l of q.lines) {
      const perUnit = l.wheels && l.quantity ? l.wheels / l.quantity : 0;
      const suggested = wheelLines.length === 1 && l === wheelLines[0] && q.wheelsDone && perUnit
        ? Math.round((q.wheelsDone / perUnit) * 100) / 100 : l.quantity;
      // Billed in batches: lines without wheels start at what the batches already carried.
      const fromBatches = q.batches.length && !(l.wheels ?? 0) ? this.batchedQty(l.id!) : null;
      this.finalQty[l.id!] = l.finalQuantity ?? fromBatches ?? suggested;
    }
    this.materials = q.workClose
      ? q.workClose.materials.map((m) => ({ ...m }))
      : this.mergedBatchMaterials();
    this.closeNotes = q.workClose?.notes ?? '';
    this.closeError.set('');
    this.productsApi.list().subscribe((ps) => this.materialSuggestions.set(ps.filter((p) => !p.countsWheels).map((p) => p.name)));
    this.closeOpen.set(true);
  }

  /** Materials of all batches added up (same description and unit), as the start of the final close. */
  private mergedBatchMaterials(): QuoteMaterial[] {
    const out: QuoteMaterial[] = [];
    for (const m of (this.q()?.batches ?? []).flatMap((b) => b.materials)) {
      const same = out.find((x) => x.description.trim().toLowerCase() === m.description.trim().toLowerCase() && (x.unit ?? '') === (m.unit ?? ''));
      if (same) same.quantity = Math.round((Number(same.quantity) + Number(m.quantity)) * 100) / 100;
      else out.push({ ...m });
    }
    return out;
  }

  protected lineFinal(l: QuoteLine) {
    const qty = Number(this.finalQty[l.id!] ?? l.quantity) || 0;
    return Math.round(qty * l.unitPrice * (1 - l.discountPercent / 100));
  }

  protected finalPreview() {
    const q = this.q();
    if (!q) return 0;
    const net = q.lines.reduce((s, l) => s + this.lineFinal(l), 0);
    return net + Math.round(net * q.taxRate);
  }

  protected saveCloseWork() {
    const q = this.q();
    if (!q) return;
    const lines = q.lines.map((l) => ({ lineId: l.id!, finalQuantity: Number(this.finalQty[l.id!]) }));
    if (lines.some((l) => !(l.finalQuantity >= 0))) return this.closeError.set('Revisa las cantidades finales.');
    const materials = this.materials.filter((m) => m.description.trim())
      .map((m) => ({ description: m.description.trim(), quantity: Number(m.quantity) || 0, unit: m.unit?.trim() || null }));
    const body = { lines, materials, notes: this.closeNotes.trim() || null };
    if (this.closeMode() === 'batch') {
      if (!lines.some((l) => l.finalQuantity > 0)) return this.closeError.set('Indica qué se terminó en este avance (al menos una cantidad).');
      const editing = this.batchEditing();
      this.busy.set(true);
      const done = (n: number) => {
        this.busy.set(false);
        this.closeOpen.set(false);
        this.toast.success(editing ? `Avance N° ${n} actualizado.` : `Avance N° ${n} registrado: ya puedes entregar y facturar esos neumáticos.`);
        this.reload();
      };
      const fail = (e: unknown) => {
        this.busy.set(false);
        this.closeError.set(errorMessage(e));
      };
      if (editing) this.api.updateBatch(editing.id, body).subscribe({ next: () => done(editing.number), error: fail });
      else this.api.createBatch(this.id(), body).subscribe({ next: (r) => done(r.number), error: fail });
      return;
    }
    this.busy.set(true);
    this.api.closeWork(this.id(), body).subscribe({
      next: () => {
        this.busy.set(false);
        this.closeOpen.set(false);
        this.toast.success(q.workClose ? 'Cierre de taller actualizado.' : 'Trabajo de taller cerrado. Listo para entregar.');
        this.reload();
      },
      error: (e) => {
        this.busy.set(false);
        this.closeError.set(errorMessage(e));
      },
    });
  }

  protected deleteMovement(m: Movement) {
    const label = MOVEMENT_TYPE[m.type].label.toLowerCase();
    if (!confirm(`¿Eliminar el movimiento "${label}" de ${m.tireCount} neumáticos (${formatDateTime(m.occurredAt)}) y sus fotos?`)) return;
    this.workApi.deleteMovement(m.id).subscribe({
      next: () => {
        this.toast.success('Movimiento eliminado.');
        this.reload();
      },
      error: (e) => this.toast.error(errorMessage(e)),
    });
  }

  protected deleteWheel(w: WheelRecord) {
    const what = [w.plate, w.position].filter(Boolean).join(' · ') || 'sin patente';
    if (!confirm(`¿Eliminar la rueda ${what} (${formatDateTime(w.workedAt)}) y sus fotos?`)) return;
    this.workApi.deleteWheel(w.id).subscribe({
      next: () => {
        this.toast.success('Rueda eliminada.');
        this.reload();
      },
      error: (e) => this.toast.error(errorMessage(e)),
    });
  }

  /** The final close was premature (more tires will come for this OC): it becomes batch N° 1. */
  protected closeToBatch() {
    if (!confirm('¿Convertir el cierre en avance parcial N° 1? Lo cerrado (cantidades, materiales y ruedas) pasa a ser el avance N° 1, las entregas hechas se mantienen y la OC queda abierta para registrar más avances y el cierre final.')) return;
    this.api.closeToBatch(this.id()).subscribe({
      next: () => {
        this.toast.success('Cierre convertido en avance N° 1. Ya puedes facturarlo y seguir con la OC.');
        this.reload();
      },
      error: (e) => this.toast.error(errorMessage(e)),
    });
  }

  protected reopenWork() {
    this.api.reopenWork(this.id()).subscribe({
      next: () => {
        this.toast.success('Trabajo de taller reabierto.');
        this.reload();
      },
      error: (e) => this.toast.error(errorMessage(e)),
    });
  }

  protected schedule() {
    const q = this.q();
    if (!q) return;
    this.apptDialog().openCreate({
      clientId: q.client.id, clientName: q.client.tradeName || q.client.name, quoteId: q.id,
      type: q.stage === 'ReadyToDeliver' || q.tiresWithKimco > 0 ? 'Delivery' : 'Pickup',
      address: [q.client.address, q.client.city].filter(Boolean).join(', ') || null,
      contactName: q.contact?.fullName ?? null, contactPhone: q.contact?.phone ?? null,
      expectedTires: q.tiresWithKimco > 0 ? q.tiresWithKimco : q.expectedWheels || null,
    });
  }

  protected openInvoice(inv?: Invoice, batch?: WorkBatch) {
    const q = this.q();
    if (!q) return;
    this.invEditing.set(inv ?? null);
    // A new invoice while the job runs in batches bills the oldest batch without invoice.
    const settle = q.stage === 'ToInvoice' || q.status === 'Completed';
    this.invBatch = inv ? inv.batchId : batch?.id ?? (settle ? null : this.batchStats().uninvoiced[0]?.id ?? null);
    this.invNumber = inv?.number ?? '';
    this.invDate = toDateInput(inv?.date ?? new Date());
    this.invDue = toDateInput(inv?.dueDate ?? null);
    const remaining = (q.workClose?.finalTotal ?? q.total) - this.billing().invoiced;
    const b = q.batches.find((x) => x.id === this.invBatch);
    this.invAmount = inv?.amount ?? b?.total ?? (remaining > 0 ? remaining : null);
    this.invNotes = inv?.notes ?? '';
    this.invFile = null;
    this.invError.set('');
    this.invoiceOpen.set(true);
  }

  protected onInvoiceBatch(id: string | null) {
    if (this.invEditing()) return;
    const q = this.q();
    if (!q) return;
    const b = q.batches.find((x) => x.id === id);
    const remaining = (q.workClose?.finalTotal ?? q.total) - this.billing().invoiced;
    this.invAmount = b?.total ?? (remaining > 0 ? remaining : null);
  }

  protected setDue(days: number) {
    const d = this.invDate ? new Date(this.invDate + 'T12:00:00') : new Date();
    d.setDate(d.getDate() + days);
    this.invDue = toDateInput(d);
  }

  protected saveInvoice() {
    const editing = this.invEditing();
    if (!this.invNumber.trim()) return this.invError.set('Ingresa el número de factura.');
    if (!this.invDate) return this.invError.set('Indica la fecha de emisión.');
    if (!this.invAmount || this.invAmount <= 0) return this.invError.set('Ingresa el monto facturado.');
    if (this.invDue && this.invDue < this.invDate) return this.invError.set('El vencimiento no puede ser anterior a la emisión.');
    if (!this.invFile && !editing?.fileUrl) return this.invError.set('Adjunta el PDF de la factura electrónica.');
    const data = {
      number: this.invNumber.trim(), date: this.invDate, amount: this.invAmount, dueDate: this.invDue || null,
      notes: this.invNotes.trim() || null, file: this.invFile, batchId: this.invBatch,
    };
    const first = !this.q()?.invoices.length;
    this.busy.set(true);
    (editing ? this.api.updateInvoice(editing.id, data) : this.api.addInvoice(this.id(), data)).subscribe({
      next: () => {
        this.busy.set(false);
        this.invoiceOpen.set(false);
        this.toast.success(editing ? 'Factura actualizada.' : data.batchId ? 'Factura del avance registrada.' : first ? 'Factura registrada. Trabajo completado.' : 'Factura agregada.');
        this.tab.set('invoice');
        this.reload();
      },
      error: (e) => {
        this.busy.set(false);
        this.invError.set(errorMessage(e));
      },
    });
  }

  protected removeInvoice() {
    const inv = this.removeTarget();
    if (!inv) return;
    this.api.deleteInvoice(inv.id).subscribe({
      next: () => {
        const last = (this.q()?.invoices.length ?? 0) <= 1;
        this.removeTarget.set(null);
        this.toast.success(last ? 'Factura quitada; el trabajo quedó reabierto.' : 'Factura quitada.');
        this.reload();
      },
      error: (e) => this.toast.error(errorMessage(e)),
    });
  }

  protected deletePayment(invoiceNumber: string, p: Payment) {
    if (!confirm(`¿Eliminar el pago de ${clp(p.amount)} (${formatDate(p.date)}) de la factura N° ${invoiceNumber}?`)) return;
    this.paymentsApi.delete(p.id).subscribe({
      next: () => {
        this.toast.success('Pago eliminado.');
        this.reload();
      },
      error: (e) => this.toast.error(errorMessage(e)),
    });
  }

  // ---------- Gastos ----------

  protected openCosts() {
    this.tab.set('costs');
    if (!this.q()?.expenses.length && this.canEditCosts()) this.editCosts();
  }

  protected editCosts() {
    const q = this.q();
    if (!q) return;
    this.costs = q.expenses.map((e) => ({ concept: e.concept, quantity: e.quantity, unitCost: e.unitCost }));
    if (!this.costs.length) this.costs.push({ concept: '', quantity: 1, unitCost: 0 });
    this.costError.set('');
    this.costEditing.set(true);
    if (!this.costSuggestions().length)
      this.productsApi.list().subscribe((ps) => this.costSuggestions.set(ps.filter((p) => !p.countsWheels).map((p) => p.name)));
  }

  protected costLine = (e: Expense) => Math.round((Number(e.quantity) || 0) * (Number(e.unitCost) || 0));
  protected costsDraftTotal = () => this.costs.reduce((s, e) => s + this.costLine(e), 0);

  protected importMaterials() {
    this.costs = this.costs.filter((c) => c.concept.trim());
    const have = new Set(this.costs.map((c) => c.concept.trim().toLowerCase()));
    for (const m of this.q()?.workClose?.materials ?? []) {
      if (have.has(m.description.trim().toLowerCase())) continue;
      this.costs.push({ concept: m.description, quantity: m.quantity, unitCost: 0 });
    }
    if (!this.costs.length) this.costs.push({ concept: '', quantity: 1, unitCost: 0 });
  }

  protected saveCosts() {
    const rows = this.costs.filter((e) => e.concept.trim() || Number(e.unitCost));
    if (rows.some((e) => !e.concept.trim())) return this.costError.set('Cada gasto necesita un concepto.');
    if (rows.some((e) => !(Number(e.quantity) >= 0) || !(Number(e.unitCost) >= 0))) return this.costError.set('Revisa cantidades y valores.');
    this.busy.set(true);
    const body = rows.map((e) => ({ concept: e.concept.trim(), quantity: Number(e.quantity) || 0, unitCost: Number(e.unitCost) || 0 }));
    this.api.saveExpenses(this.id(), body).subscribe({
      next: () => {
        this.busy.set(false);
        this.costEditing.set(false);
        this.toast.success('Gastos guardados.');
        this.reload();
      },
      error: (e) => {
        this.busy.set(false);
        this.costError.set(errorMessage(e));
      },
    });
  }

  protected remove() {
    this.api.delete(this.id()).subscribe({
      next: () => {
        this.toast.success('Borrador eliminado.');
        this.router.navigate(['/ventas/cotizaciones']);
      },
      error: (e) => {
        this.confirmDelete.set(false);
        this.toast.error(errorMessage(e));
      },
    });
  }
}

