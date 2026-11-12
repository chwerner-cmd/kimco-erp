import { Component, computed, effect, inject, input, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ClientsApi, LeadsApi, UsersApi } from '../../core/api';
import { AuthService, Perm, errorMessage } from '../../core/auth';
import { LEAD_SOURCE, LEAD_STATUS, formatDateTime, timeAgo } from '../../core/format';
import { ClientListItem, LeadDetail, LeadStatus } from '../../core/models';
import { ToastService } from '../../core/toast';
import { Icon } from '../../shared/icon';
import { Avatar, Dialog } from '../../shared/ui';
import { FollowUpDialogs, FollowUpItem, Timeline } from './crm-shared';
import { LeadForm } from './lead-form';

@Component({
  selector: 'app-lead-detail',
  imports: [FormsModule, RouterLink, Icon, Avatar, Dialog, Timeline, FollowUpItem, FollowUpDialogs, LeadForm],
  template: `
    <div class="page">
      <a routerLink="/crm/leads" class="back"><app-icon name="arrow-left" /> Contactos web</a>

      @if (lead(); as l) {
        <div class="page-header">
          <div class="row head">
            <app-avatar [name]="l.fullName" [size]="48" />
            <div>
              <h1>{{ l.fullName }}</h1>
              <div class="row muted mt-1 wrap">
                @if (l.company) { <span class="row"><app-icon name="building" [size]="14" /> {{ l.company }}</span> · }
                <span>{{ SOURCE[l.source] }}</span> · <span [title]="formatDateTime(l.createdAt)">recibido {{ timeAgo(l.createdAt) }}</span>
              </div>
            </div>
            <span class="badge" [class]="STATUS[l.status].badge">{{ STATUS[l.status].label }}</span>
          </div>
          @if (canManage && l.status !== 'Converted') {
            <div class="actions">
              <button class="btn" (click)="form().edit(l)"><app-icon name="edit" /> Editar</button>
              @if (l.status !== 'Discarded') {
                <button class="btn" (click)="askStatus('Discarded')">Descartar</button>
              } @else {
                <button class="btn" (click)="askStatus('New')">Reabrir</button>
              }
              @if (canConvert) {
                <button class="btn btn-primary" (click)="openConvert()"><app-icon name="user-check" /> Convertir en cliente</button>
              }
            </div>
          }
        </div>

        @if (l.status === 'Converted' && l.clientId) {
          <div class="alert alert-info mb">
            <app-icon name="check-circle" /> Este contacto ya es cliente:
            <a [routerLink]="['/crm/clients', l.clientId]"><strong>{{ l.clientName }}</strong></a>
          </div>
        }

        @if (canManage && l.status !== 'Converted' && l.status !== 'Discarded') {
          <div class="card pipeline mb">
            @for (s of pipeline; track s; let i = $index) {
              <button class="step" [class.done]="stepIndex() > i" [class.current]="stepIndex() === i" (click)="askStatus(s)" [disabled]="stepIndex() === i">
                <span class="num">@if (stepIndex() > i) { <app-icon name="check" [size]="12" /> } @else { {{ i + 1 }} }</span>
                {{ STATUS[s].label }}
              </button>
            }
          </div>
        }

        <div class="split">
          <div class="stack">
            @if (l.message || l.subject) {
              <div class="card">
                <div class="card-header"><h3>{{ l.subject || 'Mensaje' }}</h3>
                  @if (l.sourceDetail) { <span class="xs muted truncate">desde {{ l.sourceDetail }}</span> }
                </div>
                <div class="card-body"><p class="pre-line message">{{ l.message || '—' }}</p></div>
              </div>
            }
            <div class="card">
              <div class="card-header"><h3>Historial</h3></div>
              <div class="card-body">
                <app-timeline [target]="{ kind: 'lead', id: l.id }" [activities]="l.activities" [canAdd]="canManage" (added)="reload()" />
              </div>
            </div>
          </div>

          <div class="stack">
            <div class="card">
              <div class="card-header"><h3>Datos de contacto</h3></div>
              <div class="card-body stack">
                @if (l.email) {
                  <a class="contact-line" [href]="'mailto:' + l.email"><app-icon name="mail" /> {{ l.email }}</a>
                }
                @if (l.phone) {
                  <a class="contact-line" [href]="'tel:' + l.phone"><app-icon name="phone" /> {{ l.phone }}</a>
                  <a class="contact-line" [href]="whatsapp(l.phone)" target="_blank" rel="noopener"><app-icon name="message" /> Escribir por WhatsApp</a>
                }
                <div class="field">
                  <label for="assignee">Responsable</label>
                  <select id="assignee" class="select" [ngModel]="l.assignedTo?.id ?? null" (ngModelChange)="assign($event)" [disabled]="!canManage">
                    <option [ngValue]="null">Sin asignar</option>
                    @for (u of users(); track u.id) { <option [ngValue]="u.id">{{ u.fullName }}</option> }
                  </select>
                </div>
              </div>
            </div>

            <div class="card">
              <div class="card-header">
                <h3>Seguimientos</h3>
                @if (canFollowUp && l.status !== 'Converted') {
                  <button class="btn btn-sm" (click)="dialogs().openCreate({ kind: 'lead', id: l.id })"><app-icon name="plus" /> Agendar</button>
                }
              </div>
              <div class="card-body fu-list">
                @for (f of l.followUps; track f.id) {
                  <app-followup-item [item]="f" [showRelated]="false" [showAssignee]="true" (complete)="dialogs().openComplete($event)" (edit)="dialogs().openEdit($event)" />
                } @empty {
                  <p class="muted small">No hay seguimientos agendados.</p>
                }
              </div>
            </div>
          </div>
        </div>
      } @else {
        <div class="card card-body"><div class="skeleton" style="width: 30%; height: 24px"></div><div class="skeleton mt-3" style="width: 60%"></div></div>
      }
    </div>

    <app-followup-dialogs (changed)="reload()" />
    <app-lead-form (saved)="reload()" />

    <!-- Status change with optional comment -->
    <app-dialog [open]="!!pendingStatus()" (closed)="pendingStatus.set(null)" [width]="440"
      [title]="'Cambiar a «' + (pendingStatus() ? STATUS[pendingStatus()!].label : '') + '»'">
      <div class="field">
        <label for="st-comment">Comentario (opcional)</label>
        <textarea id="st-comment" class="textarea" [(ngModel)]="statusComment" [placeholder]="pendingStatus() === 'Discarded' ? '¿Por qué se descarta? Ej: no es público objetivo, spam…' : 'Agrega contexto para el equipo'"></textarea>
      </div>
      <div dialog-footer>
        <button class="btn" (click)="pendingStatus.set(null)">Cancelar</button>
        <button class="btn btn-primary" (click)="changeStatus()" [disabled]="busy()">Confirmar</button>
      </div>
    </app-dialog>

    <!-- Convert to client -->
    <app-dialog [open]="convertOpen()" (closed)="convertOpen.set(false)" title="Convertir en cliente" [width]="520"
      subtitle="Se creará la ficha del cliente con esta persona como contacto principal. El historial y los seguimientos pendientes se mantienen.">
      <div class="stack">
        <div class="segmented">
          <button [class.active]="convertMode() === 'new'" (click)="convertMode.set('new')">Cliente nuevo</button>
          <button [class.active]="convertMode() === 'existing'" (click)="convertMode.set('existing'); searchClients('')">Cliente existente</button>
        </div>
        @if (convertMode() === 'new') {
          <div class="field">
            <label for="cv-name" class="required">Razón social / nombre</label>
            <input id="cv-name" class="input" [(ngModel)]="convertName" />
          </div>
          <div class="field">
            <label for="cv-rut">RUT</label>
            <input id="cv-rut" class="input" [(ngModel)]="convertTaxId" placeholder="76.543.210-K" />
          </div>
        } @else {
          <div class="input-icon">
            <app-icon name="search" />
            <input class="input" placeholder="Buscar cliente…" (input)="searchClients($any($event.target).value)" aria-label="Buscar cliente" />
          </div>
          <div class="pick-list">
            @for (c of clientResults(); track c.id) {
              <button class="pick" [class.active]="convertClientId === c.id" (click)="convertClientId = c.id">
                <app-icon name="building" /> <span><strong>{{ c.tradeName || c.name }}</strong><br /><span class="xs muted">{{ c.taxId || c.city || '' }}</span></span>
              </button>
            } @empty { <p class="muted small">Sin resultados.</p> }
          </div>
        }
      </div>
      <div dialog-footer>
        <button class="btn" (click)="convertOpen.set(false)">Cancelar</button>
        <button class="btn btn-primary" (click)="convert()" [disabled]="busy() || (convertMode() === 'new' ? !convertName.trim() : !convertClientId)">Convertir</button>
      </div>
    </app-dialog>
  `,
  styles: `
    .back { display: inline-flex; align-items: center; gap: 6px; color: var(--text-3); margin-bottom: 14px; font-size: 13px; }
    .head { gap: 14px; align-items: center; }
    .wrap { flex-wrap: wrap; }
    .mb { margin-bottom: 16px; }
    .message { font-size: 15px; line-height: 1.6; }
    .contact-line { display: flex; align-items: center; gap: 10px; color: var(--text); }
    .contact-line app-icon { color: var(--text-3); }
    .fu-list { padding-top: 4px; padding-bottom: 4px; }
    .pipeline { display: flex; padding: 6px; gap: 4px; overflow-x: auto; }
    .step { flex: 1; display: flex; align-items: center; justify-content: center; gap: 8px; padding: 8px 12px; border: 0; border-radius: 8px;
      background: none; cursor: pointer; color: var(--text-3); font-weight: 500; white-space: nowrap; }
    .step:hover:not(:disabled) { background: var(--surface-hover); color: var(--text); }
    .step .num { width: 20px; height: 20px; border-radius: 50%; display: grid; place-items: center; font-size: 11px; background: var(--neutral-bg); }
    .step.done { color: var(--success); }
    .step.done .num { background: var(--success); color: #fff; }
    .step.current { background: var(--brand-50); color: var(--brand-700); cursor: default; }
    .step.current .num { background: var(--brand-600); color: #fff; }
    .pick-list { display: flex; flex-direction: column; gap: 4px; max-height: 260px; overflow: auto; }
    .pick { display: flex; gap: 10px; align-items: center; text-align: left; padding: 8px 10px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); cursor: pointer; }
    .pick:hover { background: var(--surface-hover); }
    .pick.active { border-color: var(--brand-500); background: var(--brand-50); }
  `,
})
export class LeadDetailPage {
  readonly id = input.required<string>();

  private api = inject(LeadsApi);
  private clientsApi = inject(ClientsApi);
  private router = inject(Router);
  private toast = inject(ToastService);
  private auth = inject(AuthService);
  protected users = toSignal(inject(UsersApi).lookup(), { initialValue: [] });
  protected dialogs = viewChild.required(FollowUpDialogs);
  protected form = viewChild.required(LeadForm);

  protected canManage = this.auth.can(Perm.LeadsManage);
  protected canConvert = this.auth.can(Perm.ClientsManage);
  protected canFollowUp = this.auth.can(Perm.FollowUpsManage);
  protected STATUS = LEAD_STATUS;
  protected SOURCE = LEAD_SOURCE;
  protected timeAgo = timeAgo;
  protected formatDateTime = formatDateTime;
  protected pipeline: LeadStatus[] = ['New', 'Contacted', 'Qualified'];

  protected lead = signal<LeadDetail | null>(null);
  protected stepIndex = computed(() => this.pipeline.indexOf(this.lead()?.status ?? 'New'));
  protected busy = signal(false);

  protected pendingStatus = signal<LeadStatus | null>(null);
  protected statusComment = '';

  protected convertOpen = signal(false);
  protected convertMode = signal<'new' | 'existing'>('new');
  protected convertName = '';
  protected convertTaxId = '';
  protected convertClientId: string | null = null;
  protected clientResults = signal<ClientListItem[]>([]);

  constructor() {
    effect(() => {
      this.id();
      this.lead.set(null);
      this.reload();
    });
  }

  protected reload() {
    this.api.get(this.id()).subscribe({
      next: (l) => this.lead.set(l),
      error: (e) => {
        this.toast.error(errorMessage(e, 'No se encontró el contacto.'));
        this.router.navigate(['/crm/leads']);
      },
    });
  }

  protected whatsapp(phone: string) {
    return `https://wa.me/${phone.replace(/\D/g, '')}`;
  }

  protected assign(userId: string | null) {
    this.api.assign(this.id(), userId).subscribe({
      next: () => {
        this.toast.success(userId ? 'Responsable asignado.' : 'Contacto sin asignar.');
        this.reload();
      },
      error: (e) => this.toast.error(errorMessage(e)),
    });
  }

  protected askStatus(s: LeadStatus) {
    this.statusComment = '';
    this.pendingStatus.set(s);
  }

  protected changeStatus() {
    const s = this.pendingStatus();
    if (!s) return;
    this.busy.set(true);
    this.api.changeStatus(this.id(), s, this.statusComment.trim() || null).subscribe({
      next: () => {
        this.busy.set(false);
        this.pendingStatus.set(null);
        this.toast.success(`Estado cambiado a ${LEAD_STATUS[s].label}.`);
        this.reload();
      },
      error: (e) => {
        this.busy.set(false);
        this.toast.error(errorMessage(e));
      },
    });
  }

  protected openConvert() {
    const l = this.lead();
    this.convertMode.set('new');
    this.convertName = l?.company ?? l?.fullName ?? '';
    this.convertTaxId = '';
    this.convertClientId = null;
    this.convertOpen.set(true);
  }

  protected searchClients(q: string) {
    this.clientsApi.list({ q, pageSize: 20 }).subscribe((r) => this.clientResults.set(r.items));
  }

  protected convert() {
    this.busy.set(true);
    const existing = this.convertMode() === 'existing';
    this.api
      .convert(this.id(), {
        existingClientId: existing ? this.convertClientId : null,
        clientName: existing ? null : this.convertName.trim(),
        taxId: existing ? null : this.convertTaxId.trim() || null,
      })
      .subscribe({
        next: (res) => {
          this.busy.set(false);
          this.convertOpen.set(false);
          this.toast.success('¡Listo! El contacto ahora es cliente.');
          this.router.navigate(['/crm/clients', res.clientId]);
        },
        error: (e) => {
          this.busy.set(false);
          this.toast.error(errorMessage(e));
        },
      });
  }
}
