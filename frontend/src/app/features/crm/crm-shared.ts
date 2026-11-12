import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Observable } from 'rxjs';
import { ClientsApi, FollowUpsApi, LeadsApi, UsersApi } from '../../core/api';
import { QuotesApi } from '../../core/sales-api';
import { quoteCode } from '../../core/sales-format';
import { AuthService, Perm, errorMessage } from '../../core/auth';
import {
  ACTIVITY_TYPE, LOGGABLE_ACTIVITIES, PRIORITY, daysFromToday, defaultFollowUpDate, formatDateTime, fromLocalInput,
  relativeDay, timeAgo, toLocalInput,
} from '../../core/format';
import { Activity, ActivityType, Contact, FollowUp, NewFollowUp, Priority } from '../../core/models';
import { ToastService } from '../../core/toast';
import { Icon } from '../../shared/icon';
import { Avatar, Dialog, EmptyState } from '../../shared/ui';

export type CrmTarget = { kind: 'lead' | 'client' | 'quote'; id: string };

/** Fields for a follow-up, shared by the visit form, the "new follow-up" dialog and "complete & schedule next". */
@Component({
  selector: 'app-followup-fields',
  imports: [FormsModule],
  template: `
    <div class="grid-2">
      <div class="field span-2">
        <label [for]="idp() + 'title'" class="required">¿Qué hay que hacer?</label>
        <input [id]="idp() + 'title'" class="input" [(ngModel)]="value().title" placeholder="Ej: Enviar cotización, llamar para cerrar reunión…" maxlength="200" />
      </div>
      <div class="field">
        <label [for]="idp() + 'due'" class="required">Fecha y hora</label>
        <input [id]="idp() + 'due'" type="datetime-local" class="input" [(ngModel)]="value().dueAt" />
        <div class="quick">
          @for (q of quickDates; track q.label) {
            <button type="button" class="chip" (click)="value().dueAt = q.value()">{{ q.label }}</button>
          }
        </div>
      </div>
      <div class="field">
        <label [for]="idp() + 'who'">Responsable</label>
        <select [id]="idp() + 'who'" class="select" [(ngModel)]="value().assignedToId">
          <option [ngValue]="null">Yo</option>
          @for (u of users(); track u.id) {
            @if (u.id !== me) { <option [ngValue]="u.id">{{ u.fullName }}</option> }
          }
        </select>
      </div>
      <div class="field">
        <span class="label">Prioridad</span>
        <div class="segmented">
          @for (p of priorities; track p) {
            <button type="button" [class.active]="value().priority === p" (click)="value().priority = p">{{ PRIORITY[p].label }}</button>
          }
        </div>
      </div>
      <div class="field span-2">
        <label [for]="idp() + 'notes'">Detalle</label>
        <textarea [id]="idp() + 'notes'" class="textarea" rows="2" [(ngModel)]="value().notes" placeholder="Contexto útil para quien lo haga"></textarea>
      </div>
    </div>
  `,
  styles: `
    .quick { display: flex; gap: 6px; flex-wrap: wrap; }
    .chip { border: 1px solid var(--border); background: var(--surface); border-radius: 999px; padding: 2px 10px; font-size: 12px; cursor: pointer; color: var(--text-2); }
    .chip:hover { border-color: var(--brand-500); color: var(--brand-700); }
  `,
})
export class FollowUpFields {
  /** Mutable model; the parent reads it on submit. dueAt is a datetime-local string. */
  readonly value = input.required<NewFollowUp>();
  readonly idp = input('fu-');
  protected users = toSignal(inject(UsersApi).lookup(), { initialValue: [] });
  protected me = inject(AuthService).user()?.id;
  protected PRIORITY = PRIORITY;
  protected priorities: Priority[] = ['Low', 'Normal', 'High'];
  protected quickDates = [
    { label: 'Mañana', value: () => defaultFollowUpDate(1) },
    { label: 'En 3 días', value: () => defaultFollowUpDate(3) },
    { label: 'En 1 semana', value: () => defaultFollowUpDate(7) },
    { label: 'En 1 mes', value: () => defaultFollowUpDate(30) },
  ];
}

export function emptyFollowUp(): NewFollowUp {
  return { title: '', notes: null, dueAt: defaultFollowUpDate(1), priority: 'Normal', assignedToId: null };
}

/** Converts the form model (local datetime) to the API payload (UTC ISO). */
export function followUpPayload(f: NewFollowUp): NewFollowUp {
  return { ...f, title: f.title.trim(), notes: f.notes?.trim() || null, dueAt: fromLocalInput(f.dueAt) };
}

/** Due-date pill colored by urgency. */
@Component({
  selector: 'app-due',
  imports: [Icon],
  template: `<span class="badge" [class]="cls()"><app-icon name="clock" [size]="12" /> {{ label() }}</span>`,
})
export class DueBadge {
  readonly date = input.required<string>();
  readonly done = input(false);
  protected label = computed(() => relativeDay(this.date()));
  protected cls = computed(() => {
    if (this.done()) return '';
    const d = daysFromToday(this.date());
    return d < 0 ? 'badge-danger' : d === 0 ? 'badge-warning' : 'badge-info';
  });
}

/** Follow-up list item with complete / reschedule actions. Used on the agenda, dashboard and record pages. */
@Component({
  selector: 'app-followup-item',
  imports: [Icon, DueBadge, RouterLink, Avatar],
  template: `
    @let f = item();
    <div class="fu" [class.done]="f.status !== 'Pending'">
      @if (f.status === 'Pending' && canManage) {
        <button class="tick" (click)="complete.emit(f)" title="Marcar como hecho" aria-label="Marcar como hecho"><app-icon name="check" [size]="14" /></button>
      } @else {
        <span class="tick static" [class.ok]="f.status === 'Done'"><app-icon [name]="f.status === 'Done' ? 'check' : 'x'" [size]="14" /></span>
      }
      <div class="fu-body">
        <div class="fu-title">
          <span>{{ f.title }}</span>
          @if (f.priority === 'High' && f.status === 'Pending') { <span class="badge badge-danger">Alta</span> }
        </div>
        <div class="fu-meta">
          @if (f.status === 'Pending') { <app-due [date]="f.dueAt" /> } @else { <span class="xs muted">{{ f.status === 'Done' ? 'Hecho' : 'Cancelado' }}</span> }
          @if (showRelated() && f.quoteId && f.quoteNumber) {
            <a class="xs" [routerLink]="['/ventas/cotizaciones', f.quoteId]"><app-icon name="note" [size]="12" /> {{ quoteCode(f.quoteNumber) }}</a>
          }
          @if (showAssignee()) { <span class="xs muted row"><app-avatar [name]="f.assignedTo.fullName" [size]="16" /> {{ f.assignedTo.fullName }}</span> }
        </div>
        @if (showRelated() && (f.companyName || f.contactName || f.relatedName)) {
          <div class="fu-who">
            <a class="who-main" [routerLink]="f.clientId ? ['/crm/clients', f.clientId] : ['/crm/leads', f.leadId]">
              <app-icon [name]="f.clientId || f.companyName ? 'building' : 'inbox'" [size]="13" />
              {{ f.companyName || 'Sin empresa' }}
            </a>
            @if (f.contactName) { <span><app-icon name="user" [size]="13" /> {{ f.contactName }}</span> }
            @if (f.contactPhone) { <a [href]="'tel:' + f.contactPhone"><app-icon name="phone" [size]="13" /> {{ f.contactPhone }}</a> }
          </div>
        }
        @if (f.notes) { <p class="small muted mt-1 pre-line">{{ f.notes }}</p> }
        @if (f.outcome) { <p class="small mt-1 pre-line outcome">{{ f.outcome }}</p> }
      </div>
      @if (f.status === 'Pending' && canManage) {
        <button class="btn btn-ghost btn-sm edit" (click)="edit.emit(f)" title="Reprogramar"><app-icon name="edit" /></button>
      }
    </div>
  `,
  styles: `
    .fu { display: flex; gap: 12px; align-items: flex-start; padding: 12px 0; }
    .tick { width: 22px; height: 22px; border-radius: 50%; border: 1.5px solid var(--border-strong); background: var(--surface); display: grid; place-items: center;
      color: transparent; cursor: pointer; flex-shrink: 0; margin-top: 1px; transition: all .15s; }
    button.tick:hover { border-color: var(--success); color: var(--success); background: var(--success-bg); }
    .tick.static { cursor: default; color: var(--text-3); }
    .tick.static.ok { background: var(--success); border-color: var(--success); color: #fff; }
    .fu-body { flex: 1; min-width: 0; }
    .fu-title { display: flex; gap: 8px; align-items: center; font-weight: 500; }
    .done .fu-title span:first-child { text-decoration: line-through; color: var(--text-3); }
    .fu-meta { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-top: 4px; }
    .fu-meta a { display: inline-flex; gap: 4px; align-items: center; color: var(--text-2); }
    .fu-who { display: flex; flex-wrap: wrap; gap: 4px 14px; margin-top: 6px; font-size: 13px; color: var(--text-2); }
    .fu-who > * { display: inline-flex; gap: 5px; align-items: center; min-width: 0; }
    .fu-who a { color: var(--text-2); }
    .fu-who .who-main { font-weight: 500; color: var(--text); }
    @media (max-width: 640px) { .fu-who { flex-direction: column; } }
    .outcome { border-left: 2px solid var(--success); padding-left: 8px; }
    .edit { opacity: 0; }
    .fu:hover .edit, .edit:focus-visible { opacity: 1; }
    @media (hover: none) { .edit { opacity: 1; } }
  `,
})
export class FollowUpItem {
  readonly item = input.required<FollowUp>();
  readonly showRelated = input(true);
  readonly showAssignee = input(false);
  protected quoteCode = quoteCode;
  readonly complete = output<FollowUp>();
  readonly edit = output<FollowUp>();
  protected canManage = inject(AuthService).can(Perm.FollowUpsManage);
}

/**
 * Complete / reschedule / create dialogs for follow-ups. Drop it in a page and call
 * openComplete(f), openEdit(f) or openCreate(target). Emits (changed) after any save.
 */
@Component({
  selector: 'app-followup-dialogs',
  imports: [FormsModule, Dialog, FollowUpFields],
  template: `
    <app-dialog [open]="mode() === 'complete'" (closed)="close()" title="Completar seguimiento" [subtitle]="current()?.title" [width]="560">
      <div class="stack">
        <div class="field">
          <label for="outcome">¿Cuál fue el resultado?</label>
          <textarea id="outcome" class="textarea" [(ngModel)]="outcome" placeholder="Ej: Cliente pidió reenviar cotización con descuento por volumen."></textarea>
          <span class="hint">Quedará registrado en el historial.</span>
        </div>
        <label class="switch">
          <input type="checkbox" [(ngModel)]="scheduleNext" />
          <span><strong>Programar el siguiente paso</strong></span>
        </label>
        @if (scheduleNext) { <app-followup-fields [value]="next" idp="next-" /> }
      </div>
      <div dialog-footer>
        <button class="btn" (click)="close()">Cancelar</button>
        <button class="btn btn-primary" [disabled]="saving() || (scheduleNext && !next.title.trim())" (click)="saveComplete()">Marcar como hecho</button>
      </div>
    </app-dialog>

    <app-dialog [open]="mode() === 'edit' || mode() === 'create'" (closed)="close()" [width]="560"
      [title]="mode() === 'edit' ? 'Editar seguimiento' : 'Nuevo seguimiento'">
      <app-followup-fields [value]="draft" idp="edit-" />
      <div dialog-footer>
        @if (mode() === 'edit') { <button class="btn btn-danger" (click)="cancelFollowUp()">Cancelar seguimiento</button><div class="spacer"></div> }
        <button class="btn" (click)="close()">Cerrar</button>
        <button class="btn btn-primary" [disabled]="saving() || !draft.title.trim()" (click)="saveDraft()">Guardar</button>
      </div>
    </app-dialog>
  `,
})
export class FollowUpDialogs {
  readonly changed = output<void>();
  private api = inject(FollowUpsApi);
  private toast = inject(ToastService);

  protected mode = signal<'complete' | 'edit' | 'create' | null>(null);
  protected current = signal<FollowUp | null>(null);
  protected saving = signal(false);
  private target: CrmTarget | null = null;
  protected outcome = '';
  protected scheduleNext = false;
  protected next = emptyFollowUp();
  protected draft = emptyFollowUp();

  openComplete(f: FollowUp) {
    this.current.set(f);
    this.outcome = '';
    this.scheduleNext = false;
    this.next = emptyFollowUp();
    this.mode.set('complete');
  }

  openEdit(f: FollowUp) {
    this.current.set(f);
    this.draft = { title: f.title, notes: f.notes, dueAt: toLocalInput(new Date(f.dueAt)), priority: f.priority, assignedToId: f.assignedTo.id };
    this.mode.set('edit');
  }

  openCreate(target: CrmTarget, title = '') {
    this.target = target;
    this.current.set(null);
    this.draft = { ...emptyFollowUp(), title };
    this.mode.set('create');
  }

  protected close() {
    this.mode.set(null);
  }

  protected saveComplete() {
    const f = this.current();
    if (!f) return;
    this.run(this.api.complete(f.id, this.outcome.trim() || null, this.scheduleNext ? followUpPayload(this.next) : null),
      this.scheduleNext ? 'Seguimiento completado y siguiente paso agendado.' : 'Seguimiento completado.');
  }

  protected saveDraft() {
    const f = this.current();
    if (this.mode() === 'edit' && f) {
      this.run(this.api.update(f.id, followUpPayload(this.draft)), 'Seguimiento actualizado.');
    } else if (this.target) {
      const t = this.target;
      this.run(this.api.create({
        ...followUpPayload(this.draft),
        leadId: t.kind === 'lead' ? t.id : null,
        clientId: t.kind === 'client' ? t.id : null,
        quoteId: t.kind === 'quote' ? t.id : null,
      }), 'Seguimiento agendado.');
    }
  }

  protected cancelFollowUp() {
    const f = this.current();
    if (f) this.run(this.api.cancel(f.id), 'Seguimiento cancelado.');
  }

  private run(req: Observable<unknown>, msg: string) {
    this.saving.set(true);
    req.subscribe({
      next: () => {
        this.saving.set(false);
        this.mode.set(null);
        this.toast.success(msg);
        this.changed.emit();
      },
      error: (e) => {
        this.saving.set(false);
        this.toast.error(errorMessage(e));
      },
    });
  }
}

/** Activity timeline with a composer on top to log notes, calls, visits... */
@Component({
  selector: 'app-timeline',
  imports: [FormsModule, RouterLink, Icon, Avatar, EmptyState],
  template: `
    @if (canAdd()) {
      <div class="composer">
        <div class="types">
          @for (t of types; track t.value) {
            <button type="button" [class.active]="type() === t.value" (click)="type.set(t.value)">
              {{ t.label }}
            </button>
          }
        </div>
        <textarea class="textarea" rows="3" [(ngModel)]="body" [placeholder]="placeholder()" aria-label="Detalle de la actividad"></textarea>
        <div class="composer-foot">
          @if (contacts().length && type() !== 'Note') {
            <select class="select" [(ngModel)]="contactId" aria-label="Contacto">
              <option [ngValue]="null">Sin contacto específico</option>
              @for (c of contacts(); track c.id) { <option [ngValue]="c.id">{{ c.fullName }}</option> }
            </select>
          }
          <input type="datetime-local" class="input when" [(ngModel)]="when" aria-label="Fecha" title="Fecha de la actividad" />
          <div class="spacer"></div>
          <button class="btn btn-primary btn-sm" [disabled]="!body.trim() || saving()" (click)="save()">Registrar</button>
        </div>
      </div>
    }

    <ol class="timeline">
      @for (a of activities(); track a.id) {
        <li>
          <span class="dot" [class]="'t-' + a.type"><app-icon [name]="ACT[a.type].icon" [size]="14" /></span>
          <div class="entry">
            <div class="entry-head">
              <strong>{{ a.subject || ACT[a.type].label }}</strong>
              @if (showQuoteLinks() && a.quoteId && a.quoteNumber) {
                <a class="badge badge-brand" [routerLink]="['/ventas/cotizaciones', a.quoteId]">{{ quoteCode(a.quoteNumber) }}</a>
              }
              @if (a.subject && a.type !== 'StatusChange') { <span class="badge">{{ ACT[a.type].label }}</span> }
              <span class="spacer"></span>
              <span class="xs muted" [title]="formatDateTime(a.occurredAt)">{{ timeAgo(a.occurredAt) }}</span>
            </div>
            @if (a.body) { <p class="pre-line mt-1">{{ a.body }}</p> }
            <div class="xs muted mt-1 row">
              @if (a.author) {
                <app-avatar [name]="a.author.fullName" [size]="16" /> {{ a.author.fullName }}
              } @else {
                <app-icon name="globe" [size]="14" /> Sitio web
              }
              @if (a.contactName) { · con {{ a.contactName }} }
            </div>
          </div>
        </li>
      } @empty {
        <app-empty icon="note" title="Sin actividad todavía" text="Registra la primera nota, llamada o visita." />
      }
    </ol>
  `,
  styles: `
    .composer { border: 1px solid var(--border); border-radius: var(--radius); padding: 10px; background: var(--surface-2); margin-bottom: 20px; }
    .types { display: flex; gap: 4px; flex-wrap: wrap; margin-bottom: 8px; }
    .types button { border: 1px solid transparent; background: none; padding: 4px 10px; border-radius: 6px; cursor: pointer; font-size: 13px; color: var(--text-2); font-weight: 500; }
    .types button:hover { background: var(--surface); }
    .types button.active { background: var(--surface); border-color: var(--border); color: var(--brand-700); box-shadow: var(--shadow-sm); }
    .composer .textarea { background: var(--surface); min-height: 72px; }
    .composer-foot { display: flex; gap: 8px; align-items: center; margin-top: 8px; flex-wrap: wrap; }
    .composer-foot .select { width: auto; height: 30px; font-size: 13px; }
    .when { width: auto; height: 30px; font-size: 13px; }
    .timeline { list-style: none; margin: 0; padding: 0; position: relative; }
    .timeline li { display: flex; gap: 12px; padding-bottom: 18px; position: relative; }
    .timeline li:not(:last-child)::before { content: ''; position: absolute; left: 13px; top: 30px; bottom: 0; width: 2px; background: var(--border); }
    .dot { width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center; flex-shrink: 0; background: var(--neutral-bg); color: var(--text-2); }
    .t-Visit { background: var(--success-bg); color: var(--success); }
    .t-Call, .t-WhatsApp { background: var(--violet-bg); color: var(--violet); }
    .t-Email, .t-Meeting { background: var(--info-bg); color: var(--info); }
    .t-StatusChange { background: var(--warning-bg); color: var(--warning); }
    .entry { flex: 1; min-width: 0; padding-top: 3px; }
    .entry-head { display: flex; gap: 8px; align-items: center; }
  `,
})
export class Timeline {
  readonly target = input.required<CrmTarget>();
  readonly activities = input.required<Activity[]>();
  readonly contacts = input<Contact[]>([]);
  readonly canAdd = input(true);
  /** Show a COT-xxxx badge on quote events (useful on the client timeline, redundant on the quote itself). */
  readonly showQuoteLinks = input(true);
  protected quoteCode = quoteCode;
  readonly added = output<void>();

  private leads = inject(LeadsApi);
  private clients = inject(ClientsApi);
  private quotes = inject(QuotesApi);
  private toast = inject(ToastService);
  protected ACT = ACTIVITY_TYPE;
  protected types = LOGGABLE_ACTIVITIES;
  protected timeAgo = timeAgo;
  protected formatDateTime = formatDateTime;

  protected type = signal<ActivityType>('Note');
  protected saving = signal(false);
  protected body = '';
  protected contactId: string | null = null;
  protected when = toLocalInput(new Date());
  protected placeholder = computed(() => ({
    Note: 'Escribe una nota interna…',
    Visit: '¿Qué se conversó en la visita?',
    Call: 'Resumen de la llamada…',
    Email: 'Resumen del correo enviado o recibido…',
    Meeting: 'Acuerdos de la reunión…',
    WhatsApp: 'Resumen de la conversación…',
    StatusChange: '',
  })[this.type()]);

  constructor() {
    // Reset the composer when navigating to another record.
    effect(() => {
      this.target();
      this.body = '';
      this.contactId = null;
    });
  }

  protected save() {
    const t = this.target();
    const body = {
      type: this.type(), subject: null, body: this.body.trim(), occurredAt: fromLocalInput(this.when), contactId: this.contactId,
    };
    this.saving.set(true);
    const req = t.kind === 'lead' ? this.leads.addActivity(t.id, body)
      : t.kind === 'quote' ? this.quotes.addActivity(t.id, body)
      : this.clients.addActivity(t.id, body);
    req.subscribe({
      next: () => {
        this.saving.set(false);
        this.body = '';
        this.when = toLocalInput(new Date());
        this.toast.success('Actividad registrada.');
        this.added.emit();
      },
      error: (e) => {
        this.saving.set(false);
        this.toast.error(errorMessage(e));
      },
    });
  }
}
