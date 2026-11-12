import { Component, inject, input, output, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Observable } from 'rxjs';
import { ClientsApi, UsersApi } from '../../core/api';
import { AuthService, errorMessage } from '../../core/auth';
import { formatDateTime, fromLocalInput, options, toLocalInput } from '../../core/format';
import { ClientListItem } from '../../core/models';
import { AppointmentsApi, QuotesApi } from '../../core/sales-api';
import { APPOINTMENT_TYPE, MOVEMENT_TYPE } from '../../core/sales-format';
import { Appointment, AppointmentType, Movement, Photo, QuoteListItem, SaveAppointment, WheelRecord } from '../../core/sales-models';
import { ToastService } from '../../core/toast';
import { Icon } from '../../shared/icon';
import { Dialog, EmptyState } from '../../shared/ui';

/**
 * Create/edit dialog for an appointment (pickup, delivery, on-site work…).
 * openCreate({ clientId?, quoteId?, type? }) prefills from the quote/client; openEdit(a) edits.
 */
@Component({
  selector: 'app-appointment-dialog',
  imports: [FormsModule, Dialog, Icon],
  template: `
    <app-dialog [open]="open()" (closed)="open.set(false)" [title]="editingId ? 'Editar agendamiento' : 'Agendar'" [width]="620"
      subtitle="Retiros, entregas y trabajos en terreno. Aparecerá en la app del responsable.">
      @if (error()) { <div class="alert alert-danger mb">{{ error() }}</div> }
      <div class="stack">
        <div class="field">
          <span class="label">Tipo</span>
          <div class="segmented">
            @for (t of types; track t.value) {
              <button type="button" [class.active]="m.type === t.value" (click)="m.type = t.value">
                <app-icon [name]="TYPE[t.value].icon" [size]="13" /> {{ t.label }}
              </button>
            }
          </div>
        </div>
        <div class="grid-2">
          <div class="field span-2">
            <label for="ap-client" class="required">Cliente</label>
            @if (lockClient()) {
              <input id="ap-client" class="input" [value]="clientName()" disabled />
            } @else {
              <select id="ap-client" class="select" [(ngModel)]="m.clientId" (ngModelChange)="onClient($event)">
                <option [ngValue]="''" disabled>Selecciona un cliente</option>
                @for (c of clients(); track c.id) { <option [ngValue]="c.id">{{ c.tradeName || c.name }}</option> }
              </select>
            }
          </div>
          <div class="field span-2">
            <label for="ap-quote">Cotización / trabajo</label>
            <select id="ap-quote" class="select" [(ngModel)]="m.quoteId" [disabled]="lockQuote()">
              <option [ngValue]="null">Sin cotización asociada</option>
              @for (q of quotes(); track q.id) { <option [ngValue]="q.id">{{ q.code }} · {{ q.title || q.clientName }}</option> }
            </select>
          </div>
          <div class="field">
            <label for="ap-when" class="required">Fecha y hora</label>
            <input id="ap-when" type="datetime-local" class="input" [(ngModel)]="when" />
          </div>
          <div class="field">
            <label for="ap-dur">Duración estimada</label>
            <select id="ap-dur" class="select" [(ngModel)]="m.durationMinutes">
              @for (d of durations; track d.v) { <option [ngValue]="d.v">{{ d.l }}</option> }
            </select>
          </div>
          <div class="field span-2">
            <label for="ap-addr">Dirección</label>
            <input id="ap-addr" class="input" [(ngModel)]="m.address" placeholder="Dirección donde retirar o entregar" />
          </div>
          <div class="field">
            <label for="ap-cname">Contacto en el lugar</label>
            <input id="ap-cname" class="input" [(ngModel)]="m.contactName" />
          </div>
          <div class="field">
            <label for="ap-cphone">Teléfono</label>
            <input id="ap-cphone" class="input" [(ngModel)]="m.contactPhone" />
          </div>
          <div class="field">
            <label for="ap-tires">Neumáticos esperados</label>
            <input id="ap-tires" type="number" min="0" class="input" [(ngModel)]="m.expectedTires" />
          </div>
          <div class="field">
            <label for="ap-who">Responsable</label>
            <select id="ap-who" class="select" [(ngModel)]="m.assignedToId">
              <option [ngValue]="null">Sin asignar</option>
              @for (u of users(); track u.id) { <option [ngValue]="u.id">{{ u.fullName }}</option> }
            </select>
          </div>
          <div class="field span-2">
            <label for="ap-notes">Indicaciones</label>
            <textarea id="ap-notes" class="textarea" rows="2" [(ngModel)]="m.notes" placeholder="Horario de recepción, portería, qué llevar…"></textarea>
          </div>
        </div>
      </div>
      <div dialog-footer>
        <button class="btn" (click)="open.set(false)">Cancelar</button>
        <button class="btn btn-primary" (click)="save()" [disabled]="saving()">{{ editingId ? 'Guardar' : 'Agendar' }}</button>
      </div>
    </app-dialog>
  `,
  styles: `.mb { margin-bottom: 12px; }`,
})
export class AppointmentDialog {
  readonly saved = output<Appointment>();
  private api = inject(AppointmentsApi);
  private quotesApi = inject(QuotesApi);
  private clientsApi = inject(ClientsApi);
  private toast = inject(ToastService);
  private me = inject(AuthService).user()?.id ?? null;
  protected users = toSignal(inject(UsersApi).lookup(), { initialValue: [] });
  protected TYPE = APPOINTMENT_TYPE;
  protected types = options(APPOINTMENT_TYPE);
  protected durations = [30, 60, 90, 120, 180, 240, 480].map((v) => ({ v, l: v < 60 ? `${v} min` : `${v / 60} h` }));

  protected open = signal(false);
  protected saving = signal(false);
  protected error = signal('');
  protected clients = signal<ClientListItem[]>([]);
  protected quotes = signal<QuoteListItem[]>([]);
  protected lockClient = signal(false);
  protected lockQuote = signal(false);
  protected clientName = signal('');
  protected editingId: string | null = null;
  protected when = '';
  protected m: SaveAppointment = this.empty();

  openCreate(prefill: { clientId?: string; clientName?: string; quoteId?: string; type?: AppointmentType; address?: string | null;
    contactName?: string | null; contactPhone?: string | null; expectedTires?: number | null } = {}) {
    this.editingId = null;
    this.m = {
      ...this.empty(),
      type: prefill.type ?? 'Pickup',
      clientId: prefill.clientId ?? '',
      quoteId: prefill.quoteId ?? null,
      address: prefill.address ?? null,
      contactName: prefill.contactName ?? null,
      contactPhone: prefill.contactPhone ?? null,
      expectedTires: prefill.expectedTires ?? null,
    };
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(10, 0, 0, 0);
    this.when = toLocalInput(d);
    this.lockClient.set(!!prefill.clientId);
    this.lockQuote.set(!!prefill.quoteId);
    this.clientName.set(prefill.clientName ?? '');
    this.prepare();
  }

  openEdit(a: Appointment) {
    this.editingId = a.id;
    this.m = {
      type: a.type, clientId: a.clientId, quoteId: a.quoteId, scheduledAt: a.scheduledAt, durationMinutes: a.durationMinutes,
      address: a.address, contactName: a.contactName, contactPhone: a.contactPhone, expectedTires: a.expectedTires,
      notes: a.notes, assignedToId: a.assignedTo?.id ?? null,
    };
    this.when = toLocalInput(new Date(a.scheduledAt));
    this.lockClient.set(true);
    this.lockQuote.set(false);
    this.clientName.set(a.clientName);
    this.prepare();
  }

  private prepare() {
    this.error.set('');
    if (!this.lockClient()) this.clientsApi.list({ pageSize: 500 }).subscribe((r) => this.clients.set(r.items));
    this.loadQuotes(this.m.clientId);
    this.open.set(true);
  }

  protected onClient(clientId: string) {
    this.m.quoteId = null;
    this.loadQuotes(clientId);
  }

  private loadQuotes(clientId: string) {
    this.quotes.set([]);
    if (!clientId) return;
    this.quotesApi.list({ clientId, pageSize: 100 }).subscribe((r) =>
      this.quotes.set(r.items.filter((q) => q.status !== 'Rejected' && q.status !== 'Cancelled' || q.id === this.m.quoteId)));
  }

  protected save() {
    if (!this.m.clientId) return this.error.set('Selecciona el cliente.');
    if (!this.when) return this.error.set('Indica la fecha y hora.');
    const body: SaveAppointment = {
      ...this.m,
      scheduledAt: fromLocalInput(this.when),
      address: this.m.address?.trim() || null,
      contactName: this.m.contactName?.trim() || null,
      contactPhone: this.m.contactPhone?.trim() || null,
      notes: this.m.notes?.trim() || null,
      expectedTires: this.m.expectedTires === null || (this.m.expectedTires as unknown) === '' ? null : Number(this.m.expectedTires),
    };
    this.saving.set(true);
    const req = this.editingId ? this.api.update(this.editingId, body) : this.api.create(body);
    req.subscribe({
      next: (a) => {
        this.saving.set(false);
        this.open.set(false);
        this.toast.success(this.editingId ? 'Agendamiento actualizado.' : 'Agendado.');
        this.saved.emit(a);
      },
      error: (e) => {
        this.saving.set(false);
        this.error.set(errorMessage(e));
      },
    });
  }

  private empty(): SaveAppointment {
    return {
      type: 'Pickup', clientId: '', quoteId: null, scheduledAt: '', durationMinutes: 60, address: null, contactName: null,
      contactPhone: null, expectedTires: null, notes: null, assignedToId: this.me,
    };
  }
}

/** Thumbnail grid with a full-size viewer. */
@Component({
  selector: 'app-photos',
  imports: [Icon],
  template: `
    @if (photos().length) {
      <div class="thumbs" [class.small]="small()">
        @for (p of photos(); track p.id; let i = $index) {
          <button type="button" class="thumb" (click)="viewer.set(i)" [title]="p.fileName">
            <img [src]="p.url" [alt]="p.fileName" loading="lazy" />
          </button>
        }
      </div>
    } @else if (!small()) {
      <span class="xs muted">Sin fotos</span>
    }
    @if (viewer() !== null) {
      <div class="viewer" (click)="viewer.set(null)" role="dialog" aria-label="Foto">
        <img [src]="photos()[viewer()!].url" [alt]="photos()[viewer()!].fileName" (click)="$event.stopPropagation()" />
        <div class="viewer-bar" (click)="$event.stopPropagation()">
          <button class="btn btn-sm" [disabled]="viewer() === 0" (click)="viewer.set(viewer()! - 1)"><app-icon name="chevron-left" /></button>
          <span>{{ viewer()! + 1 }} / {{ photos().length }}</span>
          <button class="btn btn-sm" [disabled]="viewer() === photos().length - 1" (click)="viewer.set(viewer()! + 1)"><app-icon name="chevron-right" /></button>
          <a class="btn btn-sm" [href]="photos()[viewer()!].url" target="_blank" rel="noopener">Abrir</a>
          <button class="btn btn-sm" (click)="viewer.set(null)"><app-icon name="x" /></button>
        </div>
      </div>
    }
  `,
  styles: `
    .thumbs { display: flex; flex-wrap: wrap; gap: 6px; }
    .thumb { width: 64px; height: 64px; padding: 0; border: 1px solid var(--border); border-radius: 8px; overflow: hidden; cursor: zoom-in; background: var(--neutral-bg); }
    .small .thumb { width: 40px; height: 40px; border-radius: 6px; }
    .thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .viewer { position: fixed; inset: 0; z-index: 2000; background: rgba(15, 23, 42, .92); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; padding: 16px; }
    .viewer img { max-width: 100%; max-height: calc(100vh - 100px); border-radius: 8px; }
    .viewer-bar { display: flex; gap: 8px; align-items: center; color: #fff; }
  `,
})
export class Photos {
  readonly photos = input.required<Photo[]>();
  readonly small = input(false);
  protected viewer = signal<number | null>(null);
}

/** List of wheels worked (ERP side: quote "Trabajo" tab, client page). With `quotes`, each row links to its job. */
@Component({
  selector: 'app-wheel-table',
  imports: [RouterLink, Icon, Photos, EmptyState],
  template: `
    @if (wheels().length) {
      <div class="table-wrap">
        <table class="table">
          <thead><tr>@if (quotes()) { <th>Trabajo</th> }<th>Patente</th><th>Posición</th><th class="hide-mobile">Neumático</th><th class="hide-mobile">Producto</th><th>Fotos</th><th class="hide-mobile">Registro</th>@if (canDelete()) { <th></th> }</tr></thead>
          <tbody>
            @for (w of wheels(); track w.id) {
              <tr>
                @if (quotes()) {
                  <td class="nowrap">
                    @if (quoteOf(w); as q) { <a [routerLink]="['/ventas/cotizaciones', q.id]">{{ q.code }}</a>@if (q.title) { <div class="secondary truncate">{{ q.title }}</div> } }
                    @else { <span class="secondary">—</span> }
                  </td>
                }
                <td class="primary-cell nowrap">{{ w.plate || '—' }}</td>
                <td>{{ w.position || '—' }}</td>
                <td class="hide-mobile">
                  {{ w.tireBrand || '' }} {{ w.tireSize || '' }}
                  @if (w.serial) { <div class="secondary">DOT/serie {{ w.serial }}</div> }
                </td>
                <td class="hide-mobile">{{ w.productName || '—' }} @if (w.productQuantity) { <span class="secondary">· {{ w.productQuantity }}</span> }</td>
                <td><app-photos [photos]="w.photos" [small]="true" /></td>
                <td class="hide-mobile secondary nowrap">{{ fmt(w.workedAt) }}<br />{{ w.workedBy.fullName }}</td>
                @if (canDelete()) {
                  <td class="nowrap"><button class="btn btn-ghost btn-sm" title="Eliminar rueda" (click)="remove.emit(w)"><app-icon name="trash" [size]="14" /></button></td>
                }
              </tr>
            }
          </tbody>
        </table>
      </div>
    } @else {
      <app-empty icon="check-circle" title="Aún no hay ruedas registradas" text="Se registran desde la app de terreno, rueda por rueda." />
    }
  `,
})
export class WheelTable {
  readonly wheels = input.required<WheelRecord[]>();
  /** The client's quotes; when given, a "Trabajo" column links each wheel to its job. */
  readonly quotes = input<QuoteListItem[] | null>(null);
  /** Shows a delete button per wheel, to fix one registered by mistake. */
  readonly canDelete = input(false);
  readonly remove = output<WheelRecord>();
  protected fmt = formatDateTime;
  protected quoteOf = (w: WheelRecord) => this.quotes()?.find((q) => q.id === w.quoteId) ?? null;
}

/** Tire hand-overs with counts and photos. */
@Component({
  selector: 'app-movement-list',
  imports: [Icon, Photos, EmptyState],
  template: `
    @for (m of movements(); track m.id) {
      <div class="mv">
        <span class="mv-icon" [class]="MT[m.type].direction"><app-icon [name]="MT[m.type].icon" [size]="16" /></span>
        <div class="grow">
          <div class="row wrap">
            <strong>{{ MT[m.type].label }}</strong>
            <span class="badge" [class.badge-success]="MT[m.type].direction === 'in'" [class.badge-info]="MT[m.type].direction === 'out'">
              {{ MT[m.type].direction === 'in' ? '+' : MT[m.type].direction === 'out' ? '−' : '' }}{{ m.tireCount }} neumáticos
            </span>
            <span class="spacer"></span>
            <span class="xs muted">{{ fmt(m.occurredAt) }}</span>
            @if (canDelete()) {
              <button class="btn btn-ghost btn-sm" title="Eliminar movimiento" (click)="remove.emit(m)"><app-icon name="trash" [size]="14" /></button>
            }
          </div>
          <div class="small muted mt-1">
            Registró {{ m.registeredBy.fullName }}
            @if (m.counterpartName) { · {{ MT[m.type].direction === 'out' ? 'Recibió' : 'Entregó' }}: {{ m.counterpartName }} @if (m.counterpartId) { ({{ m.counterpartId }}) } }
            @if (m.location) { · {{ m.location }} }
          </div>
          @if (m.notes) { <p class="small pre-line mt-1">{{ m.notes }}</p> }
          <div class="mt-2"><app-photos [photos]="m.photos" /></div>
        </div>
      </div>
    } @empty {
      <app-empty icon="refresh" title="Sin movimientos" text="Retiros, recepciones y entregas se registran desde la app de terreno." />
    }
  `,
  styles: `
    .mv { display: flex; gap: 12px; padding: 12px 0; border-bottom: 1px solid var(--border); }
    .mv:last-child { border-bottom: 0; }
    .mv-icon { width: 32px; height: 32px; border-radius: 50%; display: grid; place-items: center; background: var(--neutral-bg); color: var(--text-2); flex-shrink: 0; }
    .mv-icon.in { background: var(--success-bg); color: var(--success); }
    .mv-icon.out { background: var(--info-bg); color: var(--info); }
    .grow { flex: 1; min-width: 0; }
    .wrap { flex-wrap: wrap; }
  `,
})
export class MovementList {
  readonly movements = input.required<Movement[]>();
  /** Shows a delete button per movement, to fix one registered by mistake (e.g. twice). */
  readonly canDelete = input(false);
  readonly remove = output<Movement>();
  protected MT = MOVEMENT_TYPE;
  protected fmt = formatDateTime;
}

/** Runs an observable with saving flag + toast, the pattern every form here repeats. */
export function runWithToast<T>(req: Observable<T>, opts: { saving?: { set(v: boolean): void }; toast: ToastService; ok: string; done?: (v: T) => void; fail?: (msg: string) => void }) {
  opts.saving?.set(true);
  req.subscribe({
    next: (v) => {
      opts.saving?.set(false);
      opts.toast.success(opts.ok);
      opts.done?.(v);
    },
    error: (e) => {
      opts.saving?.set(false);
      const msg = errorMessage(e);
      if (opts.fail) opts.fail(msg);
      else opts.toast.error(msg);
    },
  });
}

