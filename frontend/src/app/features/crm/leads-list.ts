import { Component, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Subject, debounceTime } from 'rxjs';
import { LeadsApi } from '../../core/api';
import { AuthService, Perm, errorMessage } from '../../core/auth';
import { LEAD_SOURCE, LEAD_STATUS, timeAgo } from '../../core/format';
import { LeadListItem, LeadStatus } from '../../core/models';
import { ToastService } from '../../core/toast';
import { Icon } from '../../shared/icon';
import { Avatar, EmptyState } from '../../shared/ui';
import { DueBadge } from './crm-shared';
import { LeadForm } from './lead-form';

@Component({
  selector: 'app-leads-list',
  imports: [FormsModule, Icon, Avatar, EmptyState, DueBadge, LeadForm],
  template: `
    <div class="page">
      <div class="page-header">
        <div>
          <h1>Contactos web</h1>
          <p class="subtitle">Personas que escribieron desde la web u otros canales. Atiéndelos, califícalos y conviértelos en clientes.</p>
        </div>
        @if (canManage) {
          <div class="actions"><button class="btn btn-primary" (click)="form().create()"><app-icon name="plus" /> Nuevo contacto</button></div>
        }
      </div>

      <div class="card">
        <div class="toolbar">
          <div class="segmented" role="tablist">
            @for (t of tabs; track t.label) {
              <button role="tab" [class.active]="status() === t.value" [attr.aria-selected]="status() === t.value" (click)="setStatus(t.value)">
                {{ t.label }}
                @if (t.value && counts()[t.value] !== undefined) { <span class="count">{{ counts()[t.value] }}</span> }
              </button>
            }
          </div>
          <div class="spacer"></div>
          <label class="switch small"><input type="checkbox" [ngModel]="unassigned()" (ngModelChange)="unassigned.set($event); load()" /> Sin asignar</label>
          <div class="input-icon">
            <app-icon name="search" />
            <input class="input" placeholder="Nombre, empresa, correo…" (input)="search$.next($any($event.target).value)" aria-label="Buscar" />
          </div>
        </div>

        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>Contacto</th><th class="hide-mobile">Asunto</th><th class="hide-mobile">Origen</th><th>Estado</th>
                <th class="hide-mobile">Responsable</th><th class="hide-mobile">Seguimiento</th><th>Recibido</th>
              </tr>
            </thead>
            <tbody>
              @for (l of leads(); track l.id) {
                <tr class="clickable" (click)="open(l)" [class.unread]="l.status === 'New'">
                  <td>
                    <div class="row">
                      <app-avatar [name]="l.fullName" />
                      <div class="min0">
                        <div class="primary-cell truncate">{{ l.fullName }}</div>
                        <div class="secondary truncate">{{ l.company || l.email || l.phone }}</div>
                      </div>
                    </div>
                  </td>
                  <td class="hide-mobile"><span class="truncate subject">{{ l.subject || '—' }}</span></td>
                  <td class="hide-mobile secondary">{{ SOURCE[l.source] }}</td>
                  <td><span class="badge" [class]="STATUS[l.status].badge">{{ STATUS[l.status].label }}</span></td>
                  <td class="hide-mobile">
                    @if (l.assignedTo) { <span class="row small"><app-avatar [name]="l.assignedTo.fullName" [size]="22" /> {{ l.assignedTo.fullName }}</span> }
                    @else { <span class="badge badge-warning">Sin asignar</span> }
                  </td>
                  <td class="hide-mobile">@if (l.nextFollowUpAt) { <app-due [date]="l.nextFollowUpAt" /> } @else { <span class="muted">—</span> }</td>
                  <td class="secondary nowrap">{{ timeAgo(l.createdAt) }}</td>
                </tr>
              } @empty {
                @if (!loading()) {
                  <tr><td colspan="7">
                    <app-empty icon="inbox" title="No hay contactos aquí" text="Cuando alguien escriba desde la web aparecerá en esta bandeja." />
                  </td></tr>
                }
              }
              @if (loading() && leads().length === 0) {
                @for (i of [1, 2, 3, 4]; track i) { <tr><td colspan="7"><div class="skeleton" style="width: 50%"></div></td></tr> }
              }
            </tbody>
          </table>
        </div>
        <div class="pagination">
          <span>{{ total() }} contacto{{ total() === 1 ? '' : 's' }}</span>
          @if (total() > pageSize) {
            <div class="row">
              <button class="btn btn-sm" [disabled]="page() === 1" (click)="go(page() - 1)"><app-icon name="chevron-left" /></button>
              <span>Página {{ page() }} de {{ pages() }}</span>
              <button class="btn btn-sm" [disabled]="page() >= pages()" (click)="go(page() + 1)"><app-icon name="chevron-right" /></button>
            </div>
          }
        </div>
      </div>
    </div>

    <app-lead-form (saved)="router.navigate(['/crm/leads', $event])" />
  `,
  styles: `
    .min0 { min-width: 0; max-width: 260px; }
    .subject { display: block; max-width: 260px; }
    tr.unread .primary-cell { font-weight: 700; }
    tr.unread td:first-child { box-shadow: inset 3px 0 0 var(--brand-500); }
  `,
})
export class LeadsList {
  /** ?new=1 opens the "new lead" dialog (used by the top bar shortcut). */
  readonly new = input<string>();

  protected router = inject(Router);
  private api = inject(LeadsApi);
  private toast = inject(ToastService);
  protected canManage = inject(AuthService).can(Perm.LeadsManage);
  protected form = viewChild.required(LeadForm);

  protected STATUS = LEAD_STATUS;
  protected SOURCE = LEAD_SOURCE;
  protected timeAgo = timeAgo;
  protected tabs: { label: string; value: LeadStatus | null }[] = [
    { label: 'Nuevos', value: 'New' },
    { label: 'Contactados', value: 'Contacted' },
    { label: 'Calificados', value: 'Qualified' },
    { label: 'Convertidos', value: 'Converted' },
    { label: 'Descartados', value: 'Discarded' },
    { label: 'Todos', value: null },
  ];

  protected leads = signal<LeadListItem[]>([]);
  protected counts = signal<Partial<Record<LeadStatus, number>>>({});
  protected total = signal(0);
  protected loading = signal(true);
  protected status = signal<LeadStatus | null>('New');
  protected unassigned = signal(false);
  protected page = signal(1);
  protected pages = () => Math.max(1, Math.ceil(this.total() / this.pageSize));
  protected pageSize = 25;
  private q = '';
  protected search$ = new Subject<string>();

  constructor() {
    this.search$.pipe(debounceTime(250)).subscribe((v) => {
      this.q = v;
      this.page.set(1);
      this.load();
    });
    this.load();
  }

  private openNewFromUrl = effect(() => {
    if (!this.new()) return;
    untracked(() => {
      setTimeout(() => this.form().create());
      // Drop ?new=1 so the shortcut works again and a refresh doesn't reopen the dialog.
      this.router.navigate([], { queryParams: {}, replaceUrl: true });
    });
  });

  protected setStatus(s: LeadStatus | null) {
    this.status.set(s);
    this.page.set(1);
    this.load();
  }

  protected go(p: number) {
    this.page.set(p);
    this.load();
  }

  protected open(l: LeadListItem) {
    this.router.navigate(['/crm/leads', l.id]);
  }

  protected load() {
    this.loading.set(true);
    this.api.summary().subscribe((c) => this.counts.set(c));
    this.api
      .list({ q: this.q, status: this.status(), unassigned: this.unassigned() || undefined, page: this.page(), pageSize: this.pageSize })
      .subscribe({
        next: (res) => {
          this.leads.set(res.items);
          this.total.set(res.total);
          this.loading.set(false);
        },
        error: (e) => {
          this.loading.set(false);
          this.toast.error(errorMessage(e));
        },
      });
  }
}
