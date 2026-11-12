import { Component, inject, signal } from '@angular/core';
import { FormBuilder } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Subject, debounceTime } from 'rxjs';
import { ClientsApi } from '../../core/api';
import { AuthService, Perm, errorMessage } from '../../core/auth';
import { CLIENT_STATUS, timeAgo } from '../../core/format';
import { ClientListItem, ClientStatus } from '../../core/models';
import { ToastService } from '../../core/toast';
import { Icon } from '../../shared/icon';
import { Avatar, Dialog, EmptyState } from '../../shared/ui';
import { ClientFields, buildClientForm, clientPayload } from './client-form';
import { DueBadge } from './crm-shared';

@Component({
  selector: 'app-clients-list',
  imports: [RouterLink, Icon, Avatar, Dialog, EmptyState, DueBadge, ClientFields],
  template: `
    <div class="page">
      <div class="page-header">
        <div>
          <h1>Clientes</h1>
          <p class="subtitle">Empresas con las que trabajamos o que estamos prospectando.</p>
        </div>
        @if (canManage) {
          <div class="actions">
            <button class="btn" (click)="openCreate()"><app-icon name="plus" /> Nuevo cliente</button>
            <a class="btn btn-primary" routerLink="/crm/visit"><app-icon name="map-pin" /> Registrar visita</a>
          </div>
        }
      </div>

      <div class="card">
        <div class="toolbar">
          <div class="segmented">
            @for (t of statusTabs; track t.label) {
              <button [class.active]="status() === t.value" (click)="status.set(t.value); reset()">{{ t.label }}</button>
            }
          </div>
          <div class="segmented">
            @for (t of followTabs; track t.label) {
              <button [class.active]="followUp() === t.value" (click)="followUp.set(t.value); reset()">
                @if (t.value === 'overdue') { <app-icon name="alert" [size]="13" /> }
                {{ t.label }}
              </button>
            }
          </div>
          <div class="spacer"></div>
          <div class="input-icon">
            <app-icon name="search" />
            <input class="input" placeholder="Nombre, RUT, ciudad o contacto…" (input)="search$.next($any($event.target).value)" aria-label="Buscar" />
          </div>
        </div>

        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>Cliente</th><th>Estado</th><th class="hide-mobile">Contacto principal</th><th class="hide-mobile">Responsable</th>
                <th class="hide-mobile">Última actividad</th><th>Próximo seguimiento</th>
              </tr>
            </thead>
            <tbody>
              @for (c of clients(); track c.id) {
                <tr class="clickable" (click)="router.navigate(['/crm/clients', c.id])">
                  <td>
                    <div class="row">
                      <span class="logo"><app-icon name="building" /></span>
                      <div>
                        <div class="primary-cell">{{ c.tradeName || c.name }}</div>
                        <div class="secondary">{{ c.taxId || c.industry || '' }}{{ c.city ? ' · ' + c.city : '' }}</div>
                      </div>
                    </div>
                  </td>
                  <td><span class="badge" [class]="STATUS[c.status].badge">{{ STATUS[c.status].label }}</span></td>
                  <td class="hide-mobile">{{ c.primaryContact || '—' }}</td>
                  <td class="hide-mobile">
                    @if (c.owner) { <span class="row small"><app-avatar [name]="c.owner.fullName" [size]="22" /> {{ c.owner.fullName }}</span> } @else { — }
                  </td>
                  <td class="hide-mobile secondary">{{ c.lastActivityAt ? timeAgo(c.lastActivityAt) : 'Sin actividad' }}</td>
                  <td>
                    @if (c.nextFollowUpAt) { <app-due [date]="c.nextFollowUpAt" /> }
                    @else { <span class="badge">Sin seguimiento</span> }
                  </td>
                </tr>
              } @empty {
                @if (!loading()) {
                  <tr><td colspan="6">
                    <app-empty icon="building" title="No hay clientes con estos filtros" text="Registra una visita para crear tu primer cliente.">
                      @if (canManage) { <a class="btn btn-primary" routerLink="/crm/visit"><app-icon name="map-pin" /> Registrar visita</a> }
                    </app-empty>
                  </td></tr>
                }
              }
              @if (loading() && clients().length === 0) {
                @for (i of [1, 2, 3, 4]; track i) { <tr><td colspan="6"><div class="skeleton" style="width: 45%"></div></td></tr> }
              }
            </tbody>
          </table>
        </div>
        <div class="pagination">
          <span>{{ total() }} cliente{{ total() === 1 ? '' : 's' }}</span>
          @if (total() > pageSize) {
            <div class="row">
              <button class="btn btn-sm" [disabled]="page() === 1" (click)="go(page() - 1)"><app-icon name="chevron-left" /></button>
              <span>Página {{ page() }}</span>
              <button class="btn btn-sm" [disabled]="page() * pageSize >= total()" (click)="go(page() + 1)"><app-icon name="chevron-right" /></button>
            </div>
          }
        </div>
      </div>
    </div>

    <app-dialog [open]="createOpen()" (closed)="createOpen.set(false)" title="Nuevo cliente" [width]="680"
      subtitle="¿Vienes de una visita? Usa «Registrar visita» para guardar también las notas y el seguimiento.">
      @if (error()) { <div class="alert alert-danger" style="margin-bottom: 12px">{{ error() }}</div> }
      <app-client-fields [form]="form" />
      <div dialog-footer>
        <button class="btn" (click)="createOpen.set(false)">Cancelar</button>
        <button class="btn btn-primary" [disabled]="saving()" (click)="create()">Crear cliente</button>
      </div>
    </app-dialog>
  `,
  styles: `
    .logo { width: 34px; height: 34px; border-radius: 8px; background: var(--brand-50); color: var(--brand-600); display: grid; place-items: center; flex-shrink: 0; }
  `,
})
export class ClientsList {
  protected router = inject(Router);
  private api = inject(ClientsApi);
  private toast = inject(ToastService);
  private fb = inject(FormBuilder);
  protected canManage = inject(AuthService).can(Perm.ClientsManage);
  protected STATUS = CLIENT_STATUS;
  protected timeAgo = timeAgo;

  protected statusTabs: { label: string; value: ClientStatus | null }[] = [
    { label: 'Todos', value: null },
    { label: 'Activos', value: 'Active' },
    { label: 'Prospectos', value: 'Prospect' },
    { label: 'Inactivos', value: 'Inactive' },
  ];
  protected followTabs: { label: string; value: string | null }[] = [
    { label: 'Cualquiera', value: null },
    { label: 'Atrasados', value: 'overdue' },
    { label: 'Con seguimiento', value: 'pending' },
    { label: 'Sin seguimiento', value: 'none' },
  ];

  protected clients = signal<ClientListItem[]>([]);
  protected total = signal(0);
  protected loading = signal(true);
  protected status = signal<ClientStatus | null>(null);
  protected followUp = signal<string | null>(null);
  protected page = signal(1);
  protected pageSize = 25;
  private q = '';
  protected search$ = new Subject<string>();

  protected createOpen = signal(false);
  protected saving = signal(false);
  protected error = signal('');
  protected form = buildClientForm(this.fb);

  constructor() {
    this.search$.pipe(debounceTime(250)).subscribe((v) => {
      this.q = v;
      this.reset();
    });
    this.load();
  }

  protected reset() {
    this.page.set(1);
    this.load();
  }

  protected go(p: number) {
    this.page.set(p);
    this.load();
  }

  private load() {
    this.loading.set(true);
    this.api.list({ q: this.q, status: this.status(), followUp: this.followUp(), page: this.page(), pageSize: this.pageSize }).subscribe({
      next: (r) => {
        this.clients.set(r.items);
        this.total.set(r.total);
        this.loading.set(false);
      },
      error: (e) => {
        this.loading.set(false);
        this.toast.error(errorMessage(e));
      },
    });
  }

  protected openCreate() {
    this.form = buildClientForm(this.fb);
    this.form.controls.origin.setValue('Other');
    this.error.set('');
    this.createOpen.set(true);
  }

  protected create() {
    this.form.markAllAsTouched();
    if (this.form.invalid) {
      this.error.set('Revisa los campos marcados.');
      return;
    }
    this.saving.set(true);
    this.api.create(clientPayload(this.form)).subscribe({
      next: (c) => {
        this.saving.set(false);
        this.createOpen.set(false);
        this.toast.success('Cliente creado.');
        this.router.navigate(['/crm/clients', c.id]);
      },
      error: (e) => {
        this.saving.set(false);
        this.error.set(errorMessage(e));
      },
    });
  }
}
