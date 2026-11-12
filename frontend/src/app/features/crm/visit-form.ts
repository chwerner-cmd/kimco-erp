import { Component, effect, inject, input, signal } from '@angular/core';
import { FormBuilder, FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Subject, debounceTime, switchMap } from 'rxjs';
import { ClientsApi } from '../../core/api';
import { errorMessage } from '../../core/auth';
import { CLIENT_STATUS, fromLocalInput, toLocalInput } from '../../core/format';
import { ClientDetail, ClientListItem, SaveContact } from '../../core/models';
import { ToastService } from '../../core/toast';
import { Icon } from '../../shared/icon';
import { Avatar } from '../../shared/ui';
import { ClientFields, buildClientForm, clientPayload } from './client-form';
import { FollowUpFields, emptyFollowUp, followUpPayload } from './crm-shared';

/**
 * "Registrar visita": the field rep's main flow. One screen to pick or create the client,
 * note who they met, what was discussed and whether there is a next step.
 */
@Component({
  selector: 'app-visit-form',
  imports: [FormsModule, RouterLink, Icon, Avatar, ClientFields, FollowUpFields],
  template: `
    <div class="page narrow">
      <div class="page-header">
        <div>
          <h1>Registrar visita</h1>
          <p class="subtitle">Deja registro de la visita en terreno. Si es un cliente nuevo, se crea su ficha automáticamente.</p>
        </div>
      </div>

      @if (error()) { <div class="alert alert-danger mb"><app-icon name="alert" /> {{ error() }}</div> }

      <!-- 1. Client -->
      <section class="card step">
        <div class="step-head">
          <span class="num">1</span>
          <div><h2>¿A quién visitaste?</h2><p class="muted small">Busca el cliente o créalo si es la primera vez.</p></div>
          <div class="spacer"></div>
          <div class="segmented">
            <button [class.active]="mode() === 'existing'" (click)="mode.set('existing')">Cliente existente</button>
            <button [class.active]="mode() === 'new'" (click)="mode.set('new'); selected.set(null)">Cliente nuevo</button>
          </div>
        </div>
        <div class="card-body">
          @if (mode() === 'existing') {
            @if (selected(); as s) {
              <div class="selected">
                <span class="logo"><app-icon name="building" /></span>
                <div class="grow">
                  <strong>{{ s.tradeName || s.name }}</strong>
                  <div class="muted small">{{ s.taxId || '' }} {{ s.city ? '· ' + s.city : '' }}
                    <span class="badge" [class]="CS[s.status].badge">{{ CS[s.status].label }}</span></div>
                </div>
                <button class="btn btn-sm" (click)="selected.set(null)">Cambiar</button>
              </div>
              @if (existingContacts().length) {
                <p class="label mt-3">Contactos registrados</p>
                <div class="chips">
                  @for (k of existingContacts(); track k.id) {
                    <span class="person"><app-avatar [name]="k.fullName" [size]="20" /> {{ k.fullName }}<span class="muted">{{ k.position ? ' · ' + k.position : '' }}</span></span>
                  }
                </div>
              }
            } @else {
              <div class="input-icon">
                <app-icon name="search" />
                <input class="input" placeholder="Buscar por nombre, RUT, ciudad o contacto…" (input)="search$.next($any($event.target).value)" aria-label="Buscar cliente" />
              </div>
              <div class="results">
                @for (c of results(); track c.id) {
                  <button class="result" (click)="pick(c)">
                    <span class="logo sm"><app-icon name="building" [size]="14" /></span>
                    <span class="grow"><strong>{{ c.tradeName || c.name }}</strong>
                      <span class="muted small"> {{ c.taxId || '' }} {{ c.city ? '· ' + c.city : '' }}</span></span>
                    <app-icon name="chevron-right" />
                  </button>
                } @empty {
                  <p class="muted small">No encontramos clientes. <a href="" (click)="$event.preventDefault(); mode.set('new')">Crear uno nuevo</a></p>
                }
              </div>
            }
          } @else {
            <app-client-fields [form]="clientForm" [compact]="true" />
          }
        </div>
      </section>

      <!-- 2. People -->
      <section class="card step">
        <div class="step-head">
          <span class="num">2</span>
          <div><h2>¿Con quién hablaste?</h2><p class="muted small">Agrega a las personas nuevas que conociste. Opcional.</p></div>
        </div>
        <div class="card-body stack">
          @for (k of contacts; track $index; let i = $index) {
            <div class="contact-row">
              <input class="input" [(ngModel)]="k.fullName" placeholder="Nombre *" aria-label="Nombre" />
              <input class="input" [(ngModel)]="k.position" placeholder="Cargo" aria-label="Cargo" />
              <input class="input" [(ngModel)]="k.phone" placeholder="Teléfono" aria-label="Teléfono" />
              <input class="input" [(ngModel)]="k.email" placeholder="Correo" type="email" aria-label="Correo" />
              <button class="btn btn-ghost btn-icon" (click)="contacts.splice(i, 1)" aria-label="Quitar"><app-icon name="x" /></button>
            </div>
          }
          <div><button class="btn btn-sm" (click)="addContact()"><app-icon name="user-plus" /> Agregar persona</button></div>
        </div>
      </section>

      <!-- 3. Notes -->
      <section class="card step">
        <div class="step-head">
          <span class="num">3</span>
          <div><h2>¿Qué se conversó?</h2><p class="muted small">Necesidades, acuerdos, objeciones, competencia… todo suma.</p></div>
        </div>
        <div class="card-body grid-2">
          <div class="field">
            <label for="v-when" class="required">Fecha de la visita</label>
            <input id="v-when" type="datetime-local" class="input" [(ngModel)]="visitedAt" />
          </div>
          <div class="field">
            <label for="v-subject">Motivo</label>
            <input id="v-subject" class="input" [(ngModel)]="subject" list="reasons" placeholder="Ej: Presentación comercial" />
            <datalist id="reasons">@for (r of reasons; track r) { <option [value]="r"></option> }</datalist>
          </div>
          <div class="field span-2">
            <label for="v-notes" class="required">Notas de la visita</label>
            <textarea id="v-notes" class="textarea" rows="6" [(ngModel)]="notes" placeholder="Ej: Se reunió con el jefe de compras. Interesados en reponer stock mensual; piden propuesta con despacho incluido antes del viernes."></textarea>
          </div>
        </div>
      </section>

      <!-- 4. Follow-up -->
      <section class="card step">
        <div class="step-head">
          <span class="num">4</span>
          <div><h2>¿Hay que hacer seguimiento?</h2><p class="muted small">Si hay un próximo paso, agéndalo ahora para que no se pierda.</p></div>
          <div class="spacer"></div>
          <div class="segmented">
            <button [class.active]="requiresFollowUp()" (click)="requiresFollowUp.set(true)">Sí</button>
            <button [class.active]="!requiresFollowUp()" (click)="requiresFollowUp.set(false)">No</button>
          </div>
        </div>
        @if (requiresFollowUp()) {
          <div class="card-body"><app-followup-fields [value]="followUp" idp="v-fu-" /></div>
        }
      </section>

      <div class="submit-bar">
        <a class="btn" routerLink="/crm/clients">Cancelar</a>
        <button class="btn btn-primary" (click)="save()" [disabled]="saving()">
          <app-icon name="check" /> {{ saving() ? 'Guardando…' : 'Guardar visita' }}
        </button>
      </div>
    </div>
  `,
  styles: `
    .narrow { max-width: 920px; }
    .mb { margin-bottom: 16px; }
    .step { margin-bottom: 16px; }
    .step-head { display: flex; align-items: center; gap: 14px; padding: 16px 18px 0; flex-wrap: wrap; }
    .step-head h2 { font-size: 16px; }
    .num { width: 28px; height: 28px; border-radius: 50%; background: var(--brand-600); color: #fff; display: grid; place-items: center; font-weight: 600; flex-shrink: 0; }
    .logo { width: 40px; height: 40px; border-radius: 10px; background: var(--brand-50); color: var(--brand-600); display: grid; place-items: center; flex-shrink: 0; }
    .logo.sm { width: 28px; height: 28px; border-radius: 7px; }
    .selected { display: flex; gap: 12px; align-items: center; padding: 12px; border: 1px solid var(--brand-200); background: var(--brand-50); border-radius: var(--radius); }
    .grow { flex: 1; min-width: 0; }
    .results { margin-top: 10px; display: flex; flex-direction: column; gap: 4px; max-height: 280px; overflow: auto; }
    .result { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); cursor: pointer; text-align: left; }
    .result:hover { border-color: var(--brand-500); background: var(--brand-50); }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
    .person { display: inline-flex; align-items: center; gap: 6px; padding: 3px 10px 3px 4px; border: 1px solid var(--border); border-radius: 999px; font-size: 13px; }
    .contact-row { display: grid; grid-template-columns: 1.3fr 1fr 1fr 1.2fr auto; gap: 8px; }
    .submit-bar { position: sticky; bottom: 0; display: flex; justify-content: flex-end; gap: 8px; padding: 14px 0; background: linear-gradient(transparent, var(--bg) 30%); }
    .submit-bar .btn { height: 42px; padding: 0 20px; }
    @media (max-width: 720px) { .contact-row { grid-template-columns: 1fr 1fr; } }
  `,
})
export class VisitForm {
  /** ?client=<id> preselects the client (from the client page). */
  readonly client = input<string>();

  private api = inject(ClientsApi);
  private router = inject(Router);
  private toast = inject(ToastService);
  private fb = inject(FormBuilder);
  protected CS = CLIENT_STATUS;
  protected reasons = ['Presentación comercial', 'Visita de seguimiento', 'Entrega de cotización', 'Negociación', 'Postventa', 'Reclamo'];

  protected mode = signal<'existing' | 'new'>('existing');
  protected selected = signal<ClientListItem | ClientDetail | null>(null);
  protected existingContacts = signal<{ id: string; fullName: string; position: string | null }[]>([]);
  protected results = signal<ClientListItem[]>([]);
  protected search$ = new Subject<string>();
  protected clientForm = buildClientForm(this.fb);

  protected contacts: SaveContact[] = [];
  protected visitedAt = toLocalInput(new Date());
  protected subject = '';
  protected notes = '';
  protected requiresFollowUp = signal(true);
  protected followUp = emptyFollowUp();

  protected saving = signal(false);
  protected error = signal('');

  constructor() {
    this.clientForm.controls.origin.setValue('Visit');
    this.search$.pipe(debounceTime(200), switchMap((q) => this.api.list({ q, pageSize: 8 }))).subscribe((r) => this.results.set(r.items));
    this.search$.next('');

    effect(() => {
      const id = this.client();
      if (id) this.api.get(id).subscribe((c) => this.setSelected(c));
    });
  }

  protected pick(c: ClientListItem) {
    this.api.get(c.id).subscribe((d) => this.setSelected(d));
  }

  private setSelected(c: ClientDetail) {
    this.mode.set('existing');
    this.selected.set(c);
    this.existingContacts.set(c.contacts);
  }

  protected addContact() {
    this.contacts.push({ fullName: '', position: null, email: null, phone: null, isPrimary: false });
  }

  protected save() {
    this.error.set('');
    const isNew = this.mode() === 'new';
    if (isNew) {
      this.clientForm.markAllAsTouched();
      if (this.clientForm.invalid) return this.fail('Completa los datos del cliente (al menos la razón social, y un RUT válido si lo ingresas).');
    } else if (!this.selected()) {
      return this.fail('Selecciona el cliente que visitaste.');
    }
    if (!this.notes.trim()) return this.fail('Escribe las notas de la visita.');
    if (!this.visitedAt) return this.fail('Indica la fecha de la visita.');
    if (this.requiresFollowUp() && (!this.followUp.title.trim() || !this.followUp.dueAt))
      return this.fail('Indica qué hay que hacer y cuándo en el seguimiento.');

    const contacts = this.contacts.filter((k) => k.fullName.trim()).map((k, i) => ({
      fullName: k.fullName.trim(), position: k.position?.trim() || null, email: k.email?.trim() || null, phone: k.phone?.trim() || null,
      // First person met at a brand-new client becomes the primary contact.
      isPrimary: isNew && i === 0,
    }));

    this.saving.set(true);
    this.api
      .registerVisit({
        clientId: isNew ? null : this.selected()!.id,
        newClient: isNew ? clientPayload(this.clientForm) : null,
        newContacts: contacts,
        visitedAt: fromLocalInput(this.visitedAt),
        subject: this.subject.trim() || null,
        notes: this.notes.trim(),
        requiresFollowUp: this.requiresFollowUp(),
        followUp: this.requiresFollowUp() ? followUpPayload(this.followUp) : null,
      })
      .subscribe({
        next: (res) => {
          this.toast.success(this.requiresFollowUp() ? 'Visita registrada y seguimiento agendado.' : 'Visita registrada.');
          this.router.navigate(['/crm/clients', res.clientId]);
        },
        error: (e) => {
          this.saving.set(false);
          this.fail(errorMessage(e));
        },
      });
  }

  private fail(msg: string) {
    this.error.set(msg);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}
