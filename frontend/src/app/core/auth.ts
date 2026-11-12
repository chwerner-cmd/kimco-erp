import { HttpClient, HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { catchError, map, of, tap, throwError } from 'rxjs';
import { AuthUser, LoginResponse } from './models';

const TOKEN_KEY = 'kimco.token';

/** Permission keys — keep in sync with Kimco.Domain.Users.Permissions. */
export const Perm = {
  UsersView: 'users.view',
  UsersManage: 'users.manage',
  RolesManage: 'roles.manage',
  LeadsView: 'crm.leads.view',
  LeadsManage: 'crm.leads.manage',
  ClientsView: 'crm.clients.view',
  ClientsManage: 'crm.clients.manage',
  FollowUpsManage: 'crm.followups.manage',
  CrmViewAll: 'crm.viewall',
  QuotesView: 'sales.quotes.view',
  QuotesManage: 'sales.quotes.manage',
  QuotesApprove: 'sales.quotes.approve',
  ProductsManage: 'sales.products.manage',
  ScheduleView: 'ops.schedule.view',
  ScheduleManage: 'ops.schedule.manage',
  FieldWork: 'ops.field',
  PaymentsView: 'finance.payments.view',
  PaymentsManage: 'finance.payments.manage',
  ReportsView: 'reports.view',
  IntegrationsManage: 'settings.integrations',
  CompanyManage: 'settings.company',
} as const;

@Injectable({ providedIn: 'root' })
export class AuthService {
  private http = inject(HttpClient);
  private router = inject(Router);

  readonly user = signal<AuthUser | null>(null);
  readonly isAuthenticated = computed(() => this.user() !== null);

  get token(): string | null {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  }

  can(permission: string): boolean {
    return this.user()?.permissions.includes(permission) ?? false;
  }

  login(email: string, password: string) {
    return this.http.post<LoginResponse>('/api/auth/login', { email, password }).pipe(
      tap((res) => {
        localStorage.setItem(TOKEN_KEY, res.token);
        this.user.set(res.user);
      }),
    );
  }

  /** Restores the session from a stored token on app start. Resolves false if there is none or it expired. */
  restore() {
    if (!this.token) return of(false);
    return this.http.get<AuthUser>('/api/auth/me').pipe(
      tap((u) => this.user.set(u)),
      map(() => true),
      catchError(() => {
        this.clear();
        return of(false);
      }),
    );
  }

  changePassword(currentPassword: string, newPassword: string) {
    return this.http.post<void>('/api/auth/change-password', { currentPassword, newPassword });
  }

  logout() {
    this.clear();
    this.router.navigate(['/login']);
  }

  private clear() {
    localStorage.removeItem(TOKEN_KEY);
    this.user.set(null);
  }
}

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const token = auth.token;
  const authed = token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req;
  return next(authed).pipe(
    catchError((err: HttpErrorResponse) => {
      // Expired/invalid session anywhere except the login call itself → back to login.
      if (err.status === 401 && !req.url.endsWith('/auth/login') && auth.isAuthenticated()) auth.logout();
      return throwError(() => err);
    }),
  );
};

export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (auth.isAuthenticated()) return true;
  return auth.restore().pipe(
    map((ok) => ok || router.createUrlTree(['/login'], { queryParams: state.url !== '/' ? { returnUrl: state.url } : {} })),
  );
};

/** Route guard: `canActivate: [permissionGuard(Perm.UsersView)]`. */
export const permissionGuard = (permission: string): CanActivateFn => () => {
  const auth = inject(AuthService);
  return auth.can(permission) || inject(Router).createUrlTree(['/']);
};

/** Extracts a human message from an API error (ProblemDetails / validation errors). */
export function errorMessage(err: unknown, fallback = 'Ocurrió un error inesperado. Intenta nuevamente.'): string {
  if (!(err instanceof HttpErrorResponse)) return fallback;
  if (err.status === 0) return 'No hay conexión con el servidor.';
  const body = err.error as { title?: string; errors?: Record<string, string[]> } | null;
  // A 403 from a permission check has no body; one with a title explains itself (e.g. origin not allowed).
  if (err.status === 403) return body?.title ?? 'No tienes permisos para realizar esta acción.';
  const firstFieldError = body?.errors ? Object.values(body.errors).flat()[0] : undefined;
  return firstFieldError ?? body?.title ?? fallback;
}
