import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService, Perm, errorMessage } from '../../core/auth';
import { Icon } from '../../shared/icon';
import { Brand } from '../../shared/brand';

@Component({
  selector: 'app-login',
  imports: [ReactiveFormsModule, Icon, Brand],
  template: `
    <div class="login">
      <section class="hero">
        <div class="hero-inner">
          <div class="brand"><app-brand [height]="64" [dark]="true" [tagline]="true" /></div>
          <h1>Todo el trabajo de KIMCO en un solo lugar.</h1>
          <p>Clientes, cotizaciones, agenda de retiros y el registro de cada rueda, siempre al día.</p>
          <ul>
            <li><app-icon name="note" /> Cotiza y cierra cada trabajo con su factura</li>
            <li><app-icon name="calendar" /> Agenda retiros y entregas con orden</li>
            <li><app-icon name="check-circle" /> Registra cada rueda con fotos desde el celular</li>
          </ul>
        </div>
      </section>

      <section class="panel">
        <form [formGroup]="form" (ngSubmit)="submit()" class="card-login">
          <div class="mobile-brand"><app-brand [height]="44" /></div>
          <h2>Iniciar sesión</h2>
          <p class="muted mt-1">Ingresa con tu correo corporativo.</p>

          @if (error()) {
            <div class="alert alert-danger mt-4" role="alert"><app-icon name="alert" /> {{ error() }}</div>
          }

          <div class="field mt-4">
            <label for="email">Correo</label>
            <input id="email" type="email" class="input" formControlName="email" autocomplete="username" placeholder="nombre@kimco.cl" />
          </div>
          <div class="field mt-3">
            <label for="password">Contraseña</label>
            <div class="pwd">
              <input id="password" [type]="show() ? 'text' : 'password'" class="input" formControlName="password" autocomplete="current-password" />
              <button type="button" class="btn btn-ghost btn-sm" (click)="show.set(!show())">{{ show() ? 'Ocultar' : 'Mostrar' }}</button>
            </div>
          </div>

          <button class="btn btn-primary btn-block mt-4" type="submit" [disabled]="loading()">
            {{ loading() ? 'Ingresando…' : 'Ingresar' }}
          </button>
          <p class="xs muted mt-4 center">¿Olvidaste tu contraseña? Pide a un administrador que la restablezca.</p>
        </form>
      </section>
    </div>
  `,
  styles: `
    .login { min-height: 100vh; display: grid; grid-template-columns: 1.1fr 1fr; }
    .hero { background: radial-gradient(900px 500px at 110% 120%, rgba(242, 107, 15, .35) 0%, transparent 60%), linear-gradient(160deg, #0b0b0d, #1c1c1f);
      color: #fff; display: flex; align-items: center; padding: 48px; }
    .hero-inner { max-width: 460px; }
    .brand { margin-bottom: 48px; }
    .mobile-brand { display: none; margin-bottom: 28px; }
    h1 { font-size: 32px; line-height: 1.2; letter-spacing: -.02em; }
    .hero p { color: #a1a1aa; margin-top: 14px; font-size: 16px; }
    ul { list-style: none; padding: 0; margin: 32px 0 0; display: flex; flex-direction: column; gap: 14px; color: #e4e4e7; }
    li { display: flex; gap: 10px; align-items: center; }
    li app-icon { color: var(--sidebar-accent); }
    .panel { display: flex; align-items: center; justify-content: center; padding: 32px 16px; background: var(--surface); }
    .card-login { width: 100%; max-width: 380px; }
    .card-login h2 { font-size: 24px; }
    .pwd { position: relative; }
    .pwd .input { padding-right: 84px; }
    .pwd .btn { position: absolute; right: 4px; top: 4px; }
    .center { text-align: center; }
    .btn-block { height: 42px; }
    @media (max-width: 860px) { .login { grid-template-columns: 1fr; } .hero { display: none; } .mobile-brand { display: block; } }
  `,
})
export class Login {
  private auth = inject(AuthService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private fb = inject(FormBuilder).nonNullable;

  protected loading = signal(false);
  protected error = signal('');
  protected show = signal(false);
  protected form = this.fb.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', Validators.required],
  });

  protected submit() {
    if (this.form.invalid) {
      this.error.set('Ingresa tu correo y contraseña.');
      return;
    }
    this.loading.set(true);
    this.error.set('');
    const { email, password } = this.form.getRawValue();
    this.auth.login(email, password).subscribe({
      next: () => {
        // Field technicians land directly in their mobile app; everyone else in the ERP.
        const fieldOnly = this.auth.can(Perm.FieldWork)
          && ![Perm.QuotesManage, Perm.ClientsManage, Perm.ScheduleManage, Perm.UsersView].some((p) => this.auth.can(p));
        this.router.navigateByUrl(this.route.snapshot.queryParamMap.get('returnUrl') ?? (fieldOnly ? '/terreno' : '/'));
      },
      error: (e) => {
        this.loading.set(false);
        this.error.set(errorMessage(e));
      },
    });
  }
}
