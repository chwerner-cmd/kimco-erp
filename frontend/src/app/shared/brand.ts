import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';

/**
 * KIMCO logo. Uses the official artwork from /brand when present:
 *   brand/kimco-logo.png       → full logo for light backgrounds (login, printed quotes)
 *   brand/kimco-logo-dark.png  → version for dark backgrounds (sidebar, field app bar)
 * Until those files are added it falls back to a typographic wordmark in the brand colors.
 */
@Component({
  selector: 'app-brand',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!failed()) {
      <img [src]="src()" alt="KIMCO" [style.height.px]="height()" (error)="failed.set(true)" />
    } @else {
      <span class="wm" [class.dark]="dark()" [style.font-size.px]="height() * 0.62">
        <span class="k">K</span>IMCO
        @if (tagline()) { <span class="tag" [style.font-size.px]="height() * 0.17">Tu vehículo, en buenas manos</span> }
      </span>
    }
  `,
  styles: `
    :host { display: inline-flex; align-items: center; line-height: 1; }
    img { display: block; width: auto; }
    .wm { position: relative; display: inline-flex; flex-wrap: wrap; align-items: baseline; font-weight: 900; letter-spacing: .04em; color: #111; }
    .wm.dark { color: #fff; }
    .k { position: relative; }
    /* The orange slash over the K in the logo. */
    .k::after { content: ''; position: absolute; left: 30%; top: -2%; width: 62%; height: 26%; background: #f26b0f; transform: skewX(-38deg); }
    .tag { flex-basis: 100%; font-weight: 500; letter-spacing: .14em; margin-top: .35em; text-transform: uppercase; color: inherit; opacity: .8; }
  `,
})
export class Brand {
  /** Logo height in px. */
  readonly height = input(32);
  /** Use the version for dark backgrounds. */
  readonly dark = input(false);
  readonly tagline = input(false);
  protected failed = signal(false);
  protected src = computed(() => (this.dark() ? 'brand/kimco-logo-dark.png' : 'brand/kimco-logo.png'));
}
