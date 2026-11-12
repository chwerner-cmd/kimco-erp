import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { Observable, Subject, debounceTime } from 'rxjs';
import { RolesApi, UsersApi } from '../../core/api';
import { AuthService, Perm, errorMessage } from '../../core/auth';
import { timeAgo } from '../../core/format';
import { UserListItem } from '../../core/models';
import { ToastService } from '../../core/toast';
import { Icon } from '../../shared/icon';
import { Avatar, Dialog, EmptyState } from '../../shared/ui';

@Component({
  selector: 'app-users-page',
  imports: [FormsModule, ReactiveFormsModule, Icon, Avatar, Dialog, EmptyState],
  template: `
    <div class="page">
      <div class="page-header">
        <div>
          <h1>Usuarios</h1>
          <p class="subtitle">Personas con acceso a la plataforma y el rol que define qué pueden hacer.</p>
        </div>
        @if (canManage) {
          <div class="actions"><button class="btn btn-primary" (click)="openCreate()"><app-icon name="user-plus" /> Nuevo usuario</button></div>
        }
      </div>

      <div class="card">
        <div class="toolbar">
          <div class="input-icon">
            <app-icon name="search" />
            <input class="input" placeholder="Buscar por nombre o correo" [ngModel]="q()" (ngModelChange)="search$.next($event)" aria-label="Buscar" />
          </div>
          <select class="select" [ngModel]="roleId()" (ngModelChange)="roleId.set($event); load()" aria-label="Filtrar por rol">
            <option value="">Todos los roles</option>
            @for (r of roles(); track r.id) { <option [value]="r.id">{{ r.name }}</option> }
          </select>
          <div class="segmented">
            @for (opt of statusOptions; track opt.label) {
              <button [class.active]="active() === opt.value" (click)="active.set(opt.value); load()">{{ opt.label }}</button>
            }
          </div>
        </div>

        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr><th>Usuario</th><th>Rol</th><th class="hide-mobile">Cargo</th><th>Estado</th><th class="hide-mobile">Último acceso</th><th></th></tr>
            </thead>
            <tbody>
              @for (u of users(); track u.id) {
                <tr [class.clickable]="canManage" (click)="canManage && openEdit(u)">
                  <td>
                    <div class="row">
                      <app-avatar [name]="u.fullName" />
                      <div>
                        <div class="primary-cell">{{ u.fullName }} @if (u.id === me) { <span class="badge badge-brand">Tú</span> }</div>
                        <div class="secondary">{{ u.email }}</div>
                      </div>
                    </div>
                  </td>
                  <td><span class="badge">{{ u.roleName }}</span></td>
                  <td class="hide-mobile">{{ u.jobTitle || '—' }}</td>
                  <td>
                    <span class="badge dot" [class.badge-success]="u.isActive">{{ u.isActive ? 'Activo' : 'Inactivo' }}</span>
                  </td>
                  <td class="hide-mobile secondary">{{ u.lastLoginAt ? timeAgo(u.lastLoginAt) : 'Nunca' }}</td>
                  <td class="actions-cell">
                    @if (canManage) {
                      <button class="btn btn-ghost btn-sm" (click)="$event.stopPropagation(); openReset(u)" title="Restablecer contraseña">
                        <app-icon name="lock" /> <span class="hide-mobile">Contraseña</span>
                      </button>
                    }
                  </td>
                </tr>
              } @empty {
                @if (!loading()) {
                  <tr><td colspan="6"><app-empty icon="users" title="Sin resultados" text="No hay usuarios que coincidan con los filtros." /></td></tr>
                }
              }
              @if (loading() && users().length === 0) {
                @for (i of [1, 2, 3]; track i) {
                  <tr><td colspan="6"><div class="skeleton" style="width: 40%"></div></td></tr>
                }
              }
            </tbody>
          </table>
        </div>
        <div class="pagination"><span>{{ total() }} usuario{{ total() === 1 ? '' : 's' }}</span></div>
      </div>
    </div>

    <!-- Create / edit -->
    <app-dialog [open]="formOpen()" (closed)="formOpen.set(false)" [title]="editing() ? 'Editar usuario' : 'Nuevo usuario'"
      [subtitle]="editing() ? editing()!.email : 'Recibirá acceso con el correo y la contraseña que definas.'" [width]="560">
      <form [formGroup]="form" (ngSubmit)="save()" id="user-form" class="stack">
        @if (formError()) { <div class="alert alert-danger">{{ formError() }}</div> }
        <div class="grid-2">
          <div class="field span-2">
            <label for="fullName" class="required">Nombre completo</label>
            <input id="fullName" class="input" formControlName="fullName" />
          </div>
          <div class="field span-2">
            <label for="email" class="required">Correo</label>
            <input id="email" type="email" class="input" formControlName="email" />
          </div>
          @if (!editing()) {
            <div class="field span-2">
              <label for="password" class="required">Contraseña inicial</label>
              <input id="password" type="text" class="input" formControlName="password" autocomplete="new-password" />
              <span class="hint">Mínimo 8 caracteres. El usuario podrá cambiarla al ingresar.</span>
            </div>
          }
          <div class="field">
            <label for="jobTitle">Cargo</label>
            <input id="jobTitle" class="input" formControlName="jobTitle" placeholder="Ej: Ejecutivo comercial" />
          </div>
          <div class="field">
            <label for="phone">Teléfono</label>
            <input id="phone" class="input" formControlName="phone" placeholder="+56 9 …" />
          </div>
          <div class="field span-2">
            <label for="roleId" class="required">Rol</label>
            <select id="roleId" class="select" formControlName="roleId">
              <option value="" disabled>Selecciona un rol</option>
              @for (r of roles(); track r.id) { <option [value]="r.id">{{ r.name }}</option> }
            </select>
            @if (selectedRole(); as r) { <span class="hint">{{ r.description }}</span> }
          </div>
          @if (editing()) {
            <label class="switch span-2">
              <input type="checkbox" formControlName="isActive" />
              <span><strong>Usuario activo</strong><br /><span class="muted small">Un usuario inactivo no puede ingresar, pero su historial se conserva.</span></span>
            </label>
          }
        </div>
      </form>
      <div dialog-footer>
        <button class="btn" type="button" (click)="formOpen.set(false)">Cancelar</button>
        <button class="btn btn-primary" type="submit" form="user-form" [disabled]="saving()">{{ editing() ? 'Guardar cambios' : 'Crear usuario' }}</button>
      </div>
    </app-dialog>

    <!-- Reset password -->
    <app-dialog [open]="!!resetting()" (closed)="resetting.set(null)" title="Restablecer contraseña" [subtitle]="resetting()?.fullName" [width]="420">
      <div class="field">
        <label for="newPwd" class="required">Nueva contraseña</label>
        <input id="newPwd" class="input" [(ngModel)]="newPassword" minlength="8" />
        <span class="hint">Compártela con el usuario por un canal seguro.</span>
      </div>
      <div dialog-footer>
        <button class="btn" (click)="resetting.set(null)">Cancelar</button>
        <button class="btn btn-primary" [disabled]="newPassword.length < 8 || saving()" (click)="resetPassword()">Restablecer</button>
      </div>
    </app-dialog>
  `,
})
export class UsersPage {
  private api = inject(UsersApi);
  private rolesApi = inject(RolesApi);
  private toast = inject(ToastService);
  private auth = inject(AuthService);
  private fb = inject(FormBuilder).nonNullable;

  protected canManage = this.auth.can(Perm.UsersManage);
  protected me = this.auth.user()?.id;
  protected timeAgo = timeAgo;
  protected statusOptions = [
    { label: 'Activos', value: true as boolean | null },
    { label: 'Inactivos', value: false as boolean | null },
    { label: 'Todos', value: null as boolean | null },
  ];

  protected roles = toSignal(this.rolesApi.list(), { initialValue: [] });
  protected users = signal<UserListItem[]>([]);
  protected total = signal(0);
  protected loading = signal(true);
  protected q = signal('');
  protected roleId = signal('');
  protected active = signal<boolean | null>(true);
  protected search$ = new Subject<string>();

  protected formOpen = signal(false);
  protected editing = signal<UserListItem | null>(null);
  protected saving = signal(false);
  protected formError = signal('');
  protected form = this.fb.group({
    fullName: ['', [Validators.required, Validators.maxLength(120)]],
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(8)]],
    jobTitle: [''],
    phone: [''],
    roleId: ['', Validators.required],
    isActive: [true],
  });
  private roleIdValue = toSignal(this.form.controls.roleId.valueChanges, { initialValue: '' });
  protected selectedRole = computed(() => this.roles().find((r) => r.id === this.roleIdValue()));

  protected resetting = signal<UserListItem | null>(null);
  protected newPassword = '';

  constructor() {
    this.search$.pipe(debounceTime(250)).subscribe((v) => {
      this.q.set(v);
      this.load();
    });
    this.load();
  }

  protected load() {
    this.loading.set(true);
    this.api.list({ q: this.q(), roleId: this.roleId(), active: this.active(), pageSize: 200 }).subscribe({
      next: (res) => {
        this.users.set(res.items);
        this.total.set(res.total);
        this.loading.set(false);
      },
      error: (e) => {
        this.loading.set(false);
        this.toast.error(errorMessage(e));
      },
    });
  }

  protected openCreate() {
    this.editing.set(null);
    this.form.reset({ isActive: true, roleId: '' });
    this.form.controls.password.enable();
    this.formError.set('');
    this.formOpen.set(true);
  }

  protected openEdit(u: UserListItem) {
    this.editing.set(u);
    this.form.reset({
      fullName: u.fullName, email: u.email, jobTitle: u.jobTitle ?? '', phone: u.phone ?? '', roleId: u.roleId, isActive: u.isActive,
    });
    this.form.controls.password.disable();
    this.formError.set('');
    this.formOpen.set(true);
  }

  protected save() {
    this.form.markAllAsTouched();
    if (this.form.invalid) {
      this.formError.set('Revisa los campos obligatorios.');
      return;
    }
    this.saving.set(true);
    const v = this.form.getRawValue();
    const body = { ...v, jobTitle: v.jobTitle || null, phone: v.phone || null };
    const editing = this.editing();
    const req: Observable<unknown> = editing ? this.api.update(editing.id, body) : this.api.create(body);
    req.subscribe({
      next: () => {
        this.saving.set(false);
        this.formOpen.set(false);
        this.toast.success(editing ? 'Usuario actualizado.' : 'Usuario creado.');
        this.load();
      },
      error: (e) => {
        this.saving.set(false);
        this.formError.set(errorMessage(e));
      },
    });
  }

  protected openReset(u: UserListItem) {
    this.newPassword = '';
    this.resetting.set(u);
  }

  protected resetPassword() {
    const u = this.resetting();
    if (!u) return;
    this.saving.set(true);
    this.api.resetPassword(u.id, this.newPassword).subscribe({
      next: () => {
        this.saving.set(false);
        this.resetting.set(null);
        this.toast.success(`Contraseña de ${u.fullName} restablecida.`);
      },
      error: (e) => {
        this.saving.set(false);
        this.toast.error(errorMessage(e));
      },
    });
  }
}
