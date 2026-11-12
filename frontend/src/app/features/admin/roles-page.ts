import { Observable } from 'rxjs';
import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RolesApi } from '../../core/api';
import { errorMessage } from '../../core/auth';
import { Role } from '../../core/models';
import { ToastService } from '../../core/toast';
import { Icon } from '../../shared/icon';
import { Dialog } from '../../shared/ui';

interface Draft {
  id: string | null;
  name: string;
  description: string;
  permissions: Set<string>;
  isSystem: boolean;
}

@Component({
  selector: 'app-roles-page',
  imports: [FormsModule, Icon, Dialog],
  template: `
    <div class="page">
      <div class="page-header">
        <div>
          <h1>Roles y permisos</h1>
          <p class="subtitle">Define qué puede ver y hacer cada perfil. Los cambios aplican desde el próximo inicio de sesión del usuario.</p>
        </div>
        <div class="actions"><button class="btn btn-primary" (click)="newRole()"><app-icon name="plus" /> Nuevo rol</button></div>
      </div>

      <div class="layout">
        <div class="card role-list">
          @for (r of roles(); track r.id) {
            <button class="role-item" [class.active]="draft()?.id === r.id" (click)="select(r)">
              <div class="row">
                <app-icon [name]="r.isSystem ? 'star' : 'shield'" [size]="16" />
                <strong class="truncate">{{ r.name }}</strong>
              </div>
              <div class="muted xs mt-1">{{ r.userCount }} usuario{{ r.userCount === 1 ? '' : 's' }} · {{ r.permissions.length }} permisos</div>
            </button>
          }
          @if (draft() && !draft()!.id) {
            <div class="role-item active"><div class="row"><app-icon name="plus" [size]="16" /><strong>Nuevo rol</strong></div></div>
          }
        </div>

        @if (draft(); as d) {
          <div class="card">
            <div class="card-body stack">
              @if (d.isSystem) {
                <div class="alert alert-info"><app-icon name="info" /> Rol de sistema: siempre tiene todos los permisos y no puede eliminarse.</div>
              }
              <div class="grid-2">
                <div class="field">
                  <label for="rname" class="required">Nombre del rol</label>
                  <input id="rname" class="input" [(ngModel)]="d.name" [disabled]="d.isSystem" maxlength="80" />
                </div>
                <div class="field">
                  <label for="rdesc">Descripción</label>
                  <input id="rdesc" class="input" [(ngModel)]="d.description" maxlength="300" placeholder="¿Para quién es este rol?" />
                </div>
              </div>

              @for (g of catalog(); track g.module) {
                <section class="perm-group">
                  <div class="perm-head">
                    <h3>{{ g.module }}</h3>
                    @if (!d.isSystem) {
                      <button class="btn btn-ghost btn-sm" (click)="toggleGroup(g.items)">
                        {{ allChecked(g.items) ? 'Quitar todos' : 'Marcar todos' }}
                      </button>
                    }
                  </div>
                  @for (p of g.items; track p.key) {
                    <label class="perm" [class.on]="d.permissions.has(p.key)">
                      <span class="switch"><input type="checkbox" [checked]="d.permissions.has(p.key)" [disabled]="d.isSystem" (change)="toggle(p.key)" /></span>
                      <span>
                        <strong>{{ p.name }}</strong>
                        <span class="muted small d-block">{{ p.description }}</span>
                      </span>
                      <code class="xs muted">{{ p.key }}</code>
                    </label>
                  }
                </section>
              }
            </div>
            <div class="card-footer">
              @if (d.id && !d.isSystem) {
                <button class="btn btn-danger" (click)="confirmDelete.set(true)"><app-icon name="trash" /> Eliminar</button>
                <div class="spacer"></div>
              }
              <button class="btn btn-primary" (click)="save()" [disabled]="saving() || !d.name.trim()">
                {{ d.id ? 'Guardar cambios' : 'Crear rol' }}
              </button>
            </div>
          </div>
        }
      </div>
    </div>

    <app-dialog [open]="confirmDelete()" (closed)="confirmDelete.set(false)" title="¿Eliminar este rol?" [width]="420"
      subtitle="Esta acción no se puede deshacer. Solo puedes eliminar roles sin usuarios asignados.">
      <div dialog-footer>
        <button class="btn" (click)="confirmDelete.set(false)">Cancelar</button>
        <button class="btn btn-danger" (click)="remove()">Eliminar rol</button>
      </div>
    </app-dialog>
  `,
  styles: `
    .layout { display: grid; grid-template-columns: 280px minmax(0, 1fr); gap: 20px; align-items: start; }
    .role-list { padding: 6px; display: flex; flex-direction: column; gap: 2px; }
    .role-item { text-align: left; border: 0; background: none; padding: 10px 12px; border-radius: 8px; cursor: pointer; }
    .role-item:hover { background: var(--surface-hover); }
    .role-item.active { background: var(--brand-50); color: var(--brand-700); }
    .role-item.active .muted { color: var(--brand-600); }
    .perm-group { border: 1px solid var(--border); border-radius: var(--radius); overflow: hidden; }
    .perm-head { display: flex; justify-content: space-between; align-items: center; padding: 10px 14px; background: var(--surface-2); border-bottom: 1px solid var(--border); }
    .perm { display: grid; grid-template-columns: auto 1fr auto; gap: 12px; align-items: center; padding: 12px 14px; border-bottom: 1px solid var(--border); cursor: pointer; }
    .perm:last-child { border-bottom: 0; }
    .perm:hover { background: var(--surface-2); }
    .d-block { display: block; }
    code { background: var(--neutral-bg); padding: 2px 6px; border-radius: 4px; }
    @media (max-width: 900px) { .layout { grid-template-columns: 1fr; } code { display: none; } .perm { grid-template-columns: auto 1fr; } }
  `,
})
export class RolesPage {
  private api = inject(RolesApi);
  private toast = inject(ToastService);

  protected roles = signal<Role[]>([]);
  protected catalog = toSignal(this.api.catalog(), { initialValue: [] });
  protected draft = signal<Draft | null>(null);
  protected saving = signal(false);
  protected confirmDelete = signal(false);
  // Bumped on every toggle so computed-free template bindings re-read the Set.
  private version = signal(0);
  protected allChecked = (items: { key: string }[]) => {
    this.version();
    return items.every((i) => this.draft()?.permissions.has(i.key));
  };

  constructor() {
    this.load();
  }

  private load(selectId?: string) {
    this.api.list().subscribe((roles) => {
      this.roles.set(roles);
      const target = roles.find((r) => r.id === (selectId ?? this.draft()?.id)) ?? roles[0];
      if (target) this.select(target);
    });
  }

  protected select(r: Role) {
    this.draft.set({ id: r.id, name: r.name, description: r.description ?? '', permissions: new Set(r.permissions), isSystem: r.isSystem });
  }

  protected newRole() {
    this.draft.set({ id: null, name: '', description: '', permissions: new Set(), isSystem: false });
  }

  protected toggle(key: string) {
    const d = this.draft();
    if (!d) return;
    if (d.permissions.has(key)) d.permissions.delete(key);
    else d.permissions.add(key);
    this.draft.set({ ...d });
    this.version.update((v) => v + 1);
  }

  protected toggleGroup(items: { key: string }[]) {
    const d = this.draft();
    if (!d) return;
    const all = this.allChecked(items);
    items.forEach((i) => (all ? d.permissions.delete(i.key) : d.permissions.add(i.key)));
    this.draft.set({ ...d });
    this.version.update((v) => v + 1);
  }

  protected save() {
    const d = this.draft();
    if (!d) return;
    this.saving.set(true);
    const body = { name: d.name.trim(), description: d.description.trim() || null, permissions: [...d.permissions] };
    const req: Observable<unknown> = d.id ? this.api.update(d.id, body) : this.api.create(body);
    req.subscribe({
      next: (created) => {
        this.saving.set(false);
        this.toast.success(d.id ? 'Rol actualizado.' : 'Rol creado.');
        this.load(d.id ?? (created as Role).id);
      },
      error: (e) => {
        this.saving.set(false);
        this.toast.error(errorMessage(e));
      },
    });
  }

  protected remove() {
    const id = this.draft()?.id;
    if (!id) return;
    this.api.delete(id).subscribe({
      next: () => {
        this.confirmDelete.set(false);
        this.toast.success('Rol eliminado.');
        this.draft.set(null);
        this.load();
      },
      error: (e) => {
        this.confirmDelete.set(false);
        this.toast.error(errorMessage(e));
      },
    });
  }
}
