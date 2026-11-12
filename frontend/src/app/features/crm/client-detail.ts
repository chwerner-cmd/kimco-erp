import { Observable } from 'rxjs';
import { Component, computed, effect, inject, input, signal, viewChild } from '@angular/core';
import { FormBuilder, FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ClientsApi } from '../../core/api';
import { AuthService, Perm, errorMessage } from '../../core/auth';
import { CLIENT_STATUS, LEAD_SOURCE, formatDate } from '../../core/format';
import { ClientDetail, Contact, SaveContact } from '../../core/models';
import { ToastService } from '../../core/toast';
import { Icon } from '../../shared/icon';
import { Avatar, Dialog } from '../../shared/ui';
import { ClientFields, buildClientForm, clientPayload } from './client-form';
import { FollowUpDialogs, FollowUpItem, Timeline } from './crm-shared';
import { ReportsApi } from '../../core/sales-api';
import { QUOTE_STATUS, clp } from '../../core/sales-format';
import { ClientWork } from '../../core/sales-models';
import { WheelTable } from '../sales/sales-shared';
import { ClientVehicles } from './client-vehicles';

type Tab = 'activity' | 'contacts' | 'followups' | 'work' | 'vehicles' | 'info';

@Component({
  selector: 'app-client-detail',
  imports: [FormsModule, RouterLink, Icon, Avatar, Dialog, ClientFields, Timeline, FollowUpItem, FollowUpDialogs, WheelTable, ClientVehicles],
  template: `
    <div class="page">
      <a routerLink="/crm/clients" class="back"><app-icon name="arrow-left" /> Clientes</a>

      @if (client(); as c) {
        <div class="page-header">
          <div class="row head">
            <span class="logo"><app-icon name="building" [size]="24" /></span>
            <div>
              <div class="row"><h1>{{ c.tradeName || c.name }}</h1>
                <span class="badge" [class]="STATUS[c.status].badge">{{ STATUS[c.status].label }}</span></div>
              <div class="muted mt-1">
                @if (c.tradeName) { {{ c.name }} · }
                @if (c.taxId) { RUT {{ c.taxId }} · }
                {{ c.industry || 'Sin rubro' }}{{ c.city ? ' · ' + c.city : '' }}
              </div>
            </div>
          </div>
          @if (canManage) {
            <div class="actions">
              <button class="btn" (click)="openEdit(c)"><app-icon name="edit" /> Editar</button>
              @if (canQuote) { <a class="btn" routerLink="/ventas/cotizaciones/nueva" [queryParams]="{ cliente: c.id }"><app-icon name="note" /> Nueva cotización</a> }
              <a class="btn btn-primary" routerLink="/crm/visit" [queryParams]="{ client: c.id }"><app-icon name="map-pin" /> Registrar visita</a>
            </div>
          }
        </div>

        <div class="kpis">
          <div class="kpi"><span class="muted xs">Responsable</span>
            <span class="row">@if (c.owner) { <app-avatar [name]="c.owner.fullName" [size]="20" /> {{ c.owner.fullName }} } @else { — }</span></div>
          <div class="kpi"><span class="muted xs">Próximo seguimiento</span>
            <span [class.text-danger]="overdue() > 0">{{ nextFollowUp() ? (nextFollowUp()!.title) : 'Ninguno agendado' }}</span></div>
          <div class="kpi"><span class="muted xs">Visitas registradas</span><span>{{ visits() }}</span></div>
          <div class="kpi"><span class="muted xs">Cliente desde</span><span>{{ formatDate(c.createdAt) }}</span></div>
        </div>

        @if (overdue() > 0) {
          <div class="alert alert-warning mb"><app-icon name="alert" /> Hay {{ overdue() }} seguimiento{{ overdue() > 1 ? 's' : '' }} atrasado{{ overdue() > 1 ? 's' : '' }} con este cliente.</div>
        }

        <div class="split">
          <div class="card">
            <div class="tabs" role="tablist">
              <button [class.active]="tab() === 'activity'" (click)="tab.set('activity')">Actividad <span class="badge">{{ c.activities.length }}</span></button>
              <button [class.active]="tab() === 'contacts'" (click)="tab.set('contacts')">Contactos <span class="badge">{{ c.contacts.length }}</span></button>
              <button [class.active]="tab() === 'followups'" (click)="tab.set('followups')">Seguimientos <span class="badge">{{ pending().length }}</span></button>
              <button [class.active]="tab() === 'work'" (click)="openWork()">Trabajos @if (work()) { <span class="badge">{{ work()!.wheelsDone }}</span> }</button>
              <button [class.active]="tab() === 'vehicles'" (click)="tab.set('vehicles')">Vehículos</button>
              <button [class.active]="tab() === 'info'" (click)="tab.set('info')">Datos</button>
            </div>
            <div class="card-body">
              @switch (tab()) {
                @case ('activity') {
                  <app-timeline [target]="{ kind: 'client', id: c.id }" [activities]="c.activities" [contacts]="c.contacts" [canAdd]="canManage" (added)="reload()" />
                }
                @case ('contacts') {
                  <div class="contacts">
                    @for (k of c.contacts; track k.id) {
                      <div class="contact">
                        <app-avatar [name]="k.fullName" [size]="40" />
                        <div class="grow">
                          <div class="row"><strong>{{ k.fullName }}</strong> @if (k.isPrimary) { <span class="badge badge-brand">Principal</span> }</div>
                          <div class="muted small">{{ k.position || 'Sin cargo' }}</div>
                          <div class="row small mt-1 wrap">
                            @if (k.email) { <a [href]="'mailto:' + k.email" class="row"><app-icon name="mail" [size]="14" /> {{ k.email }}</a> }
                            @if (k.phone) { <a [href]="'tel:' + k.phone" class="row"><app-icon name="phone" [size]="14" /> {{ k.phone }}</a> }
                          </div>
                        </div>
                        @if (canManage) {
                          <button class="btn btn-ghost btn-sm btn-icon" (click)="openContact(k)" aria-label="Editar contacto"><app-icon name="edit" /></button>
                        }
                      </div>
                    } @empty { <p class="muted">Aún no hay personas de contacto.</p> }
                  </div>
                  @if (canManage) { <button class="btn mt-4" (click)="openContact(null)"><app-icon name="user-plus" /> Agregar contacto</button> }
                }
                @case ('followups') {
                  @if (canFollowUp) {
                    <button class="btn btn-sm" (click)="dialogs().openCreate({ kind: 'client', id: c.id })"><app-icon name="plus" /> Agendar seguimiento</button>
                  }
                  <div class="mt-2">
                    @for (f of c.followUps; track f.id) {
                      <app-followup-item [item]="f" [showRelated]="false" [showAssignee]="true" (complete)="dialogs().openComplete($event)" (edit)="dialogs().openEdit($event)" />
                    } @empty { <p class="muted mt-2">No hay seguimientos para este cliente.</p> }
                  </div>
                }
                @case ('work') {
                  @if (work(); as w) {
                    <div class="wk">
                      <div><span class="muted xs">Ruedas trabajadas</span><strong>{{ w.wheelsDone }}</strong></div>
                      <div><span class="muted xs">Cotizaciones</span><strong>{{ w.quotes }}</strong></div>
                      <div><span class="muted xs">Aprobado</span><strong>{{ clp(w.approvedAmount) }}</strong></div>
                      <div><span class="muted xs">Facturado</span><strong>{{ clp(w.invoicedAmount) }}</strong></div>
                    </div>
                    <h3 class="mt-4">Cotizaciones y trabajos</h3>
                    @for (q of w.quoteList; track q.id) {
                      <a class="qrow" [routerLink]="['/ventas/cotizaciones', q.id]">
                        <strong>{{ q.code }}</strong>
                        <span class="grow truncate">{{ q.title || '—' }}</span>
                        <span class="badge" [class]="QS[q.status].badge">{{ QS[q.status].label }}</span>
                        @if (q.expectedWheels) { <span class="xs muted">{{ q.wheelsDone }}/{{ q.expectedWheels }} ruedas</span> }
                        <span class="nowrap">{{ clp(q.total) }}</span>
                      </a>
                    } @empty { <p class="muted small mt-2">Sin cotizaciones.</p> }
                    <h3 class="mt-4">Últimas ruedas trabajadas</h3>
                    <p class="xs muted mt-1">Cada rueda pertenece a un trabajo (cotización). Toca su código para ver el trabajo completo, con movimientos, cierre de taller y factura.</p>
                    <div class="mt-2"><app-wheel-table [wheels]="w.recentWheels" [quotes]="w.quoteList" /></div>
                  } @else { <div class="skeleton" style="width: 50%"></div> }
                }
                @case ('vehicles') {
                  <app-client-vehicles [clientId]="c.id" />
                }
                @case ('info') {
                  <dl class="dl">
                    <dt>Razón social</dt><dd>{{ c.name }}</dd>
                    <dt>Nombre fantasía</dt><dd>{{ c.tradeName || '—' }}</dd>
                    <dt>RUT</dt><dd>{{ c.taxId || '—' }}</dd>
                    <dt>Rubro</dt><dd>{{ c.industry || '—' }}</dd>
                    <dt>Teléfono</dt><dd>{{ c.phone || '—' }}</dd>
                    <dt>Correo</dt><dd>{{ c.email || '—' }}</dd>
                    <dt>Sitio web</dt><dd>@if (c.website) { <a [href]="websiteUrl(c.website)" target="_blank" rel="noopener">{{ c.website }}</a> } @else { — }</dd>
                    <dt>Dirección</dt><dd>{{ c.address || '—' }}{{ c.city ? ', ' + c.city : '' }}{{ c.region ? ', ' + c.region : '' }}</dd>
                    <dt>Origen</dt><dd>{{ SOURCE[c.origin] }}</dd>
                    <dt>Notas</dt><dd class="pre-line">{{ c.notes || '—' }}</dd>
                  </dl>
                }
              }
            </div>
          </div>

          <div class="stack">
            <div class="card">
              <div class="card-header"><h3>Pendientes</h3>
                @if (canFollowUp) { <button class="btn btn-sm btn-ghost" (click)="dialogs().openCreate({ kind: 'client', id: c.id })"><app-icon name="plus" /></button> }
              </div>
              <div class="card-body side-list">
                @for (f of pending(); track f.id) {
                  <app-followup-item [item]="f" [showRelated]="false" (complete)="dialogs().openComplete($event)" (edit)="dialogs().openEdit($event)" />
                } @empty { <p class="muted small">Nada pendiente. ¿Agendamos el próximo paso?</p> }
              </div>
            </div>
            <div class="card">
              <div class="card-header"><h3>Contacto principal</h3></div>
              <div class="card-body">
                @if (c.contacts[0]; as k) {
                  <div class="row"><app-avatar [name]="k.fullName" /><div><strong>{{ k.fullName }}</strong><div class="muted small">{{ k.position }}</div></div></div>
                  <div class="stack mt-3 small">
                    @if (k.phone) { <a [href]="'tel:' + k.phone" class="row"><app-icon name="phone" /> {{ k.phone }}</a> }
                    @if (k.email) { <a [href]="'mailto:' + k.email" class="row"><app-icon name="mail" /> {{ k.email }}</a> }
                  </div>
                } @else { <p class="muted small">Sin contactos.</p> }
              </div>
            </div>
          </div>
        </div>
      } @else {
        <div class="card card-body"><div class="skeleton" style="width: 30%; height: 24px"></div><div class="skeleton mt-3" style="width: 60%"></div></div>
      }
    </div>

    <app-followup-dialogs (changed)="reload()" />

    <app-dialog [open]="editOpen()" (closed)="editOpen.set(false)" title="Editar cliente" [width]="680">
      @if (error()) { <div class="alert alert-danger" style="margin-bottom: 12px">{{ error() }}</div> }
      <app-client-fields [form]="form" />
      <div dialog-footer>
        <button class="btn" (click)="editOpen.set(false)">Cancelar</button>
        <button class="btn btn-primary" [disabled]="saving()" (click)="saveClient()">Guardar cambios</button>
      </div>
    </app-dialog>

    <app-dialog [open]="contactOpen()" (closed)="contactOpen.set(false)" [title]="contactId ? 'Editar contacto' : 'Nuevo contacto'" [width]="520">
      <div class="grid-2">
        <div class="field span-2"><label for="k-name" class="required">Nombre</label><input id="k-name" class="input" [(ngModel)]="contact.fullName" /></div>
        <div class="field span-2"><label for="k-pos">Cargo</label><input id="k-pos" class="input" [(ngModel)]="contact.position" placeholder="Ej: Jefe de compras" /></div>
        <div class="field"><label for="k-mail">Correo</label><input id="k-mail" type="email" class="input" [(ngModel)]="contact.email" /></div>
        <div class="field"><label for="k-phone">Teléfono</label><input id="k-phone" class="input" [(ngModel)]="contact.phone" /></div>
        <label class="check span-2"><input type="checkbox" [(ngModel)]="contact.isPrimary" /> Contacto principal</label>
      </div>
      <div dialog-footer>
        @if (contactId) { <button class="btn btn-danger" (click)="deleteContact()"><app-icon name="trash" /> Eliminar</button><div class="spacer"></div> }
        <button class="btn" (click)="contactOpen.set(false)">Cancelar</button>
        <button class="btn btn-primary" [disabled]="saving() || !contact.fullName?.trim()" (click)="saveContact()">Guardar</button>
      </div>
    </app-dialog>
  `,
  styles: `
    .back { display: inline-flex; align-items: center; gap: 6px; color: var(--text-3); margin-bottom: 14px; font-size: 13px; }
    .head { gap: 14px; }
    .logo { width: 52px; height: 52px; border-radius: 12px; background: var(--brand-50); color: var(--brand-600); display: grid; place-items: center; }
    .mb { margin-bottom: 16px; }
    .wrap { flex-wrap: wrap; gap: 12px; }
    .kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 1px; background: var(--border); border: 1px solid var(--border);
      border-radius: var(--radius-lg); overflow: hidden; margin-bottom: 16px; }
    .kpi { background: var(--surface); padding: 12px 16px; display: flex; flex-direction: column; gap: 4px; font-weight: 500; min-width: 0; }
    .kpi > span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .wk { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
    .wk > div { border: 1px solid var(--border); border-radius: var(--radius); padding: 10px 12px; display: flex; flex-direction: column; gap: 2px; }
    .wk strong { font-size: 17px; }
    .qrow { display: flex; gap: 10px; align-items: center; padding: 10px 4px; border-bottom: 1px solid var(--border); color: var(--text); text-decoration: none; }
    .qrow:hover { background: var(--surface-hover); text-decoration: none; }
    .qrow .grow { flex: 1; min-width: 0; }
    @media (max-width: 720px) { .wk { grid-template-columns: 1fr 1fr; } }
    .contacts { display: flex; flex-direction: column; }
    .contact { display: flex; gap: 12px; align-items: flex-start; padding: 12px 0; border-bottom: 1px solid var(--border); }
    .contact:last-child { border-bottom: 0; }
    .grow { flex: 1; min-width: 0; }
    .side-list { padding-top: 4px; padding-bottom: 4px; }
    @media (max-width: 720px) { .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  `,
})
export class ClientDetailPage {
  readonly id = input.required<string>();

  private api = inject(ClientsApi);
  private router = inject(Router);
  private toast = inject(ToastService);
  private fb = inject(FormBuilder);
  private auth = inject(AuthService);
  protected dialogs = viewChild.required(FollowUpDialogs);

  protected canManage = this.auth.can(Perm.ClientsManage);
  protected canFollowUp = this.auth.can(Perm.FollowUpsManage);
  protected STATUS = CLIENT_STATUS;
  protected SOURCE = LEAD_SOURCE;
  protected formatDate = formatDate;

  protected client = signal<ClientDetail | null>(null);
  protected tab = signal<Tab>('activity');
  /** ?tab=work opens the work tab (links from reports). */
  readonly tabParam = input<string>(undefined, { alias: 'tab' });
  protected work = signal<ClientWork | null>(null);
  protected canQuote = inject(AuthService).can(Perm.QuotesManage);
  protected QS = QUOTE_STATUS;
  protected clp = clp;
  private reportsApi = inject(ReportsApi);

  protected openWork() {
    this.tab.set('work');
    this.reportsApi.clientWork(this.id()).subscribe((w) => this.work.set(w));
  }
  protected pending = computed(() => this.client()?.followUps.filter((f) => f.status === 'Pending') ?? []);
  protected nextFollowUp = computed(() => this.pending()[0]);
  protected overdue = computed(() => this.pending().filter((f) => new Date(f.dueAt).getTime() < Date.now()).length);
  protected visits = computed(() => this.client()?.activities.filter((a) => a.type === 'Visit').length ?? 0);

  protected saving = signal(false);
  protected error = signal('');
  protected editOpen = signal(false);
  protected form = buildClientForm(this.fb);

  protected contactOpen = signal(false);
  protected contactId: string | null = null;
  protected contact: SaveContact = { fullName: '', position: null, email: null, phone: null, isPrimary: false };

  constructor() {
    effect(() => {
      this.id();
      this.client.set(null);
      this.work.set(null);
      this.reload();
      if (this.tabParam() === 'work') this.openWork();
    });
  }

  protected reload() {
    this.api.get(this.id()).subscribe({
      next: (c) => this.client.set(c),
      error: (e) => {
        this.toast.error(errorMessage(e, 'No se encontró el cliente.'));
        this.router.navigate(['/crm/clients']);
      },
    });
  }

  protected websiteUrl(w: string) {
    return /^https?:\/\//.test(w) ? w : `https://${w}`;
  }

  protected openEdit(c: ClientDetail) {
    this.form = buildClientForm(this.fb, c);
    this.error.set('');
    this.editOpen.set(true);
  }

  protected saveClient() {
    this.form.markAllAsTouched();
    if (this.form.invalid) {
      this.error.set('Revisa los campos marcados.');
      return;
    }
    this.saving.set(true);
    this.api.update(this.id(), clientPayload(this.form)).subscribe({
      next: () => {
        this.saving.set(false);
        this.editOpen.set(false);
        this.toast.success('Cliente actualizado.');
        this.reload();
      },
      error: (e) => {
        this.saving.set(false);
        this.error.set(errorMessage(e));
      },
    });
  }

  protected openContact(k: Contact | null) {
    this.contactId = k?.id ?? null;
    this.contact = k
      ? { fullName: k.fullName, position: k.position, email: k.email, phone: k.phone, isPrimary: k.isPrimary }
      : { fullName: '', position: null, email: null, phone: null, isPrimary: false };
    this.contactOpen.set(true);
  }

  protected saveContact() {
    const body: SaveContact = {
      ...this.contact,
      fullName: this.contact.fullName.trim(),
      position: this.contact.position?.trim() || null,
      email: this.contact.email?.trim() || null,
      phone: this.contact.phone?.trim() || null,
    };
    this.saving.set(true);
    const req: Observable<unknown> = this.contactId ? this.api.updateContact(this.id(), this.contactId, body) : this.api.addContact(this.id(), body);
    req.subscribe({
      next: () => {
        this.saving.set(false);
        this.contactOpen.set(false);
        this.toast.success('Contacto guardado.');
        this.reload();
      },
      error: (e) => {
        this.saving.set(false);
        this.toast.error(errorMessage(e));
      },
    });
  }

  protected deleteContact() {
    if (!this.contactId || !confirm('¿Eliminar este contacto?')) return;
    this.api.deleteContact(this.id(), this.contactId).subscribe({
      next: () => {
        this.contactOpen.set(false);
        this.toast.success('Contacto eliminado.');
        this.reload();
      },
      error: (e) => this.toast.error(errorMessage(e)),
    });
  }
}
