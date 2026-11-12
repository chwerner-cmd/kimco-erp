import { Component, Injectable, inject, signal } from '@angular/core';
import { Icon } from '../shared/icon';

export interface Toast {
  id: number;
  kind: 'success' | 'error' | 'info';
  text: string;
}

@Injectable({ providedIn: 'root' })
export class ToastService {
  readonly toasts = signal<Toast[]>([]);
  private seq = 0;

  success(text: string) {
    this.push('success', text);
  }
  error(text: string) {
    this.push('error', text);
  }
  info(text: string) {
    this.push('info', text);
  }

  dismiss(id: number) {
    this.toasts.update((list) => list.filter((t) => t.id !== id));
  }

  private push(kind: Toast['kind'], text: string) {
    const id = ++this.seq;
    this.toasts.update((list) => [...list, { id, kind, text }]);
    setTimeout(() => this.dismiss(id), kind === 'error' ? 6000 : 3500);
  }
}

@Component({
  selector: 'app-toasts',
  imports: [Icon],
  template: `
    <div class="toasts" aria-live="polite">
      @for (t of toast.toasts(); track t.id) {
        <div class="toast" [class]="t.kind" role="status">
          <app-icon [name]="t.kind === 'success' ? 'check-circle' : t.kind === 'error' ? 'alert' : 'info'" [size]="18" />
          <span>{{ t.text }}</span>
          <button class="btn btn-ghost btn-icon btn-sm" (click)="toast.dismiss(t.id)" aria-label="Cerrar">
            <app-icon name="x" [size]="14" />
          </button>
        </div>
      }
    </div>
  `,
  styles: `
    .toasts { position: fixed; right: 20px; bottom: 20px; z-index: 1000; display: flex; flex-direction: column; gap: 8px; max-width: min(420px, calc(100vw - 32px)); }
    .toast { display: flex; align-items: center; gap: 10px; padding: 10px 10px 10px 14px; border-radius: 10px; background: #0f172a; color: #fff; box-shadow: var(--shadow-lg); animation: in .2s ease-out; }
    .toast span { flex: 1; }
    .toast.success app-icon { color: #4ade80; }
    .toast.error app-icon { color: #f87171; }
    .toast.info app-icon { color: #93c5fd; }
    .toast .btn { color: #cbd5e1; }
    .toast .btn:hover { background: rgba(255,255,255,.1); color: #fff; }
    @keyframes in { from { opacity: 0; transform: translateY(8px); } }
  `,
})
export class Toasts {
  protected toast = inject(ToastService);
}
