import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, input, output, viewChild } from '@angular/core';
import { initials } from '../core/format';
import { Icon } from './icon';

/** Round avatar with initials; color is derived from the name so each person is recognizable. */
@Component({
  selector: 'app-avatar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="avatar" [style.width.px]="size()" [style.height.px]="size()" [style.font-size.px]="size() * 0.4"
    [style.background]="bg()" [title]="name() ?? ''">{{ text() }}</span>`,
  styles: `.avatar { display: inline-flex; align-items: center; justify-content: center; border-radius: 50%; color: #fff; font-weight: 600; flex-shrink: 0; letter-spacing: .02em; }`,
})
export class Avatar {
  readonly name = input<string | null | undefined>();
  readonly size = input(32);
  protected text = computed(() => initials(this.name()));
  protected bg = computed(() => {
    const palette = ['#2554e0', '#0e9384', '#c4320a', '#7a5af8', '#dd2590', '#0086c9', '#4e5ba6', '#b54708'];
    const n = [...(this.name() ?? '')].reduce((a, c) => a + c.charCodeAt(0), 0);
    return palette[n % palette.length];
  });
}

@Component({
  selector: 'app-empty',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="empty">
      <div class="empty-icon"><app-icon [name]="icon()" [size]="22" /></div>
      <h3>{{ title() }}</h3>
      @if (text()) { <p>{{ text() }}</p> }
      <div class="mt-3"><ng-content /></div>
    </div>
  `,
})
export class EmptyState {
  readonly icon = input('inbox');
  readonly title = input.required<string>();
  readonly text = input<string>();
}

/**
 * Modal dialog built on the native <dialog> element (focus trap, Esc and backdrop for free).
 * Usage: <app-dialog [open]="x()" (closed)="x.set(false)" title="..."> body <div dialog-footer>buttons</div></app-dialog>
 */
@Component({
  selector: 'app-dialog',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dlg (close)="closed.emit()" (click)="onBackdrop($event)" [style.max-width.px]="width()" aria-labelledby="dlg-title">
      <div class="dlg-header">
        <div>
          <h2 id="dlg-title">{{ title() }}</h2>
          @if (subtitle()) { <p class="muted small mt-1">{{ subtitle() }}</p> }
        </div>
        <button type="button" class="btn btn-ghost btn-icon btn-sm" (click)="close()" aria-label="Cerrar"><app-icon name="x" /></button>
      </div>
      <div class="dlg-body"><ng-content /></div>
      <div class="dlg-footer"><ng-content select="[dialog-footer]" /></div>
    </dialog>
  `,
  styles: `
    dialog { width: calc(100vw - 32px); padding: 0; border: 0; border-radius: var(--radius-lg); box-shadow: var(--shadow-lg); color: var(--text); background: var(--surface); }
    dialog[open] { animation: pop .18s ease-out; }
    dialog::backdrop { background: rgba(15, 23, 42, .45); backdrop-filter: blur(2px); }
    .dlg-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; padding: 18px 20px 0; }
    .dlg-body { padding: 16px 20px 20px; max-height: calc(100vh - 200px); overflow: auto; }
    .dlg-footer { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 20px; background: var(--surface-2); border-top: 1px solid var(--border); }
    .dlg-footer:empty { display: none; }
    @keyframes pop { from { opacity: 0; transform: translateY(8px) scale(.98); } }
  `,
})
export class Dialog {
  readonly open = input(false);
  readonly title = input.required<string>();
  readonly subtitle = input<string>();
  readonly width = input(520);
  readonly closed = output<void>();
  private dlg = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');

  constructor() {
    effect(() => {
      const el = this.dlg().nativeElement;
      if (this.open() && !el.open) el.showModal();
      if (!this.open() && el.open) el.close();
    });
  }

  close() {
    this.dlg().nativeElement.close();
  }

  protected onBackdrop(e: MouseEvent) {
    if (e.target === this.dlg().nativeElement) this.close();
  }
}
