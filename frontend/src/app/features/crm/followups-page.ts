import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { FollowUpsApi, UsersApi } from '../../core/api';
import { AuthService, Perm, errorMessage } from '../../core/auth';
import { daysFromToday } from '../../core/format';
import { FollowUp } from '../../core/models';
import { ToastService } from '../../core/toast';
import { EmptyState } from '../../shared/ui';
import { FollowUpDialogs, FollowUpItem } from './crm-shared';

interface Bucket {
  key: string;
  title: string;
  tone: string;
  items: FollowUp[];
}

/** Agenda of follow-ups grouped as Atrasados / Hoy / Mañana / Esta semana / Más adelante. */
@Component({
  selector: 'app-followups-page',
  imports: [FormsModule, EmptyState, FollowUpItem, FollowUpDialogs],
  template: `
    <div class="page narrow">
      <div class="page-header">
        <div>
          <h1>Seguimientos</h1>
          <p class="subtitle">Tus próximos pasos con contactos y clientes, ordenados por urgencia.</p>
        </div>
      </div>

      <div class="card">
        <div class="toolbar">
          <div class="segmented">
            <button [class.active]="view() === 'pending'" (click)="view.set('pending'); load()">Pendientes</button>
            <button [class.active]="view() === 'done'" (click)="view.set('done'); load()">Completados</button>
          </div>
          <div class="spacer"></div>
          @if (canViewAll) {
            <select class="select" [ngModel]="who()" (ngModelChange)="who.set($event); load()" aria-label="Responsable">
              <option value="me">Mis seguimientos</option>
              <option value="all">Todo el equipo</option>
              @for (u of users(); track u.id) { <option [value]="u.id">{{ u.fullName }}</option> }
            </select>
          }
        </div>

        <div class="card-body">
          @if (view() === 'pending') {
            @for (b of buckets(); track b.key) {
              @if (b.items.length) {
                <section class="bucket">
                  <h3 [class]="b.tone">{{ b.title }} <span class="badge">{{ b.items.length }}</span></h3>
                  @for (f of b.items; track f.id) {
                    <app-followup-item [item]="f" [showAssignee]="who() !== 'me'" (complete)="dialogs().openComplete($event)" (edit)="dialogs().openEdit($event)" />
                  }
                </section>
              }
            }
          } @else {
            @for (f of items(); track f.id) {
              <app-followup-item [item]="f" [showAssignee]="who() !== 'me'" />
            }
          }
          @if (!loading() && items().length === 0) {
            <app-empty icon="calendar-check" [title]="view() === 'pending' ? '¡Todo al día!' : 'Aún no hay seguimientos completados'"
              [text]="view() === 'pending' ? 'No tienes seguimientos pendientes. Agenda uno desde la ficha de un cliente o contacto.' : ''" />
          }
          @if (loading()) { <div class="skeleton" style="width: 50%"></div><div class="skeleton mt-3" style="width: 35%"></div> }
        </div>
      </div>
    </div>
    <app-followup-dialogs (changed)="load()" />
  `,
  styles: `
    .narrow { max-width: 920px; }
    .bucket { margin-bottom: 20px; }
    .bucket:last-child { margin-bottom: 0; }
    .bucket h3 { font-size: 13px; text-transform: uppercase; letter-spacing: .05em; color: var(--text-3); display: flex; align-items: center; gap: 8px;
      padding-bottom: 6px; border-bottom: 1px solid var(--border); }
    .bucket h3.danger { color: var(--danger); }
    .bucket h3.warning { color: var(--warning); }
    .bucket app-followup-item { display: block; border-bottom: 1px solid var(--border); }
    .bucket app-followup-item:last-child { border-bottom: 0; }
  `,
})
export class FollowUpsPage {
  private api = inject(FollowUpsApi);
  private toast = inject(ToastService);
  protected dialogs = viewChild.required(FollowUpDialogs);
  protected canViewAll = inject(AuthService).can(Perm.CrmViewAll);
  protected users = toSignal(inject(UsersApi).lookup(), { initialValue: [] });

  protected view = signal<'pending' | 'done'>('pending');
  protected who = signal<string>('me');
  protected items = signal<FollowUp[]>([]);
  protected loading = signal(true);

  protected buckets = computed<Bucket[]>(() => {
    const b: Bucket[] = [
      { key: 'overdue', title: 'Atrasados', tone: 'danger', items: [] },
      { key: 'today', title: 'Hoy', tone: 'warning', items: [] },
      { key: 'tomorrow', title: 'Mañana', tone: '', items: [] },
      { key: 'week', title: 'Próximos 7 días', tone: '', items: [] },
      { key: 'later', title: 'Más adelante', tone: '', items: [] },
    ];
    for (const f of this.items()) {
      const d = daysFromToday(f.dueAt);
      const i = d < 0 ? 0 : d === 0 ? 1 : d === 1 ? 2 : d <= 7 ? 3 : 4;
      b[i].items.push(f);
    }
    return b;
  });

  constructor() {
    this.load();
  }

  protected load() {
    this.loading.set(true);
    const who = this.who();
    this.api
      .list({
        status: this.view() === 'pending' ? 'Pending' : 'Done',
        mine: who === 'me',
        assignedToId: who !== 'me' && who !== 'all' ? who : null,
      })
      .subscribe({
        next: (items) => {
          this.items.set(items);
          this.loading.set(false);
        },
        error: (e) => {
          this.loading.set(false);
          this.toast.error(errorMessage(e));
        },
      });
  }
}
