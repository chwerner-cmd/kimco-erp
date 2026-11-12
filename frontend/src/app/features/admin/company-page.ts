import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { errorMessage } from '../../core/auth';
import { ACCOUNT_TYPES, CompanyApi, SaveCompany } from '../../core/company';
import { timeAgo } from '../../core/format';
import { ToastService } from '../../core/toast';
import { Icon } from '../../shared/icon';

/** Administración → Empresa: the data clients need to register KIMCO as a supplier and pay by transfer. */
@Component({
  selector: 'app-company-page',
  imports: [FormsModule, Icon],
  template: `
    <div class="page narrow">
      <div class="page-header">
        <div>
          <h1>Empresa</h1>
          <p class="subtitle">Datos de facturación y de transferencia que salen en las cotizaciones, para que los clientes nos inscriban como proveedor y puedan pagar.</p>
        </div>
      </div>

      @if (form(); as f) {
        <section class="card">
          <div class="card-header"><h2><app-icon name="building" /> Datos de facturación</h2></div>
          <div class="card-body">
            <div class="grid-2">
              <div class="field"><label for="c-legal">Razón social *</label><input id="c-legal" class="input" [(ngModel)]="f.legalName" maxlength="200" /></div>
              <div class="field"><label for="c-trade">Nombre de fantasía</label><input id="c-trade" class="input" [(ngModel)]="f.tradeName" maxlength="120" placeholder="KIMCO" /></div>
              <div class="field"><label for="c-rut">RUT</label><input id="c-rut" class="input" [(ngModel)]="f.taxId" maxlength="20" placeholder="76.123.456-7" /></div>
              <div class="field"><label for="c-giro">Giro</label><input id="c-giro" class="input" [(ngModel)]="f.activity" maxlength="200" /></div>
              <div class="field"><label for="c-addr">Dirección</label><input id="c-addr" class="input" [(ngModel)]="f.address" maxlength="250" /></div>
              <div class="field"><label for="c-city">Comuna / ciudad</label><input id="c-city" class="input" [(ngModel)]="f.city" maxlength="80" /></div>
              <div class="field"><label for="c-bill">Correo de facturación</label><input id="c-bill" type="email" class="input" [(ngModel)]="f.billingEmail" maxlength="200" />
                <span class="hint">Donde los clientes envían órdenes de compra y piden facturas.</span></div>
              <div class="field"><label for="c-phone">Teléfono</label><input id="c-phone" class="input" [(ngModel)]="f.phone" maxlength="40" /></div>
              <div class="field"><label for="c-mail">Correo de contacto</label><input id="c-mail" type="email" class="input" [(ngModel)]="f.email" maxlength="200" /></div>
              <div class="field"><label for="c-web">Sitio web</label><input id="c-web" class="input" [(ngModel)]="f.website" maxlength="200" /></div>
            </div>
          </div>
        </section>

        <section class="card mt-4">
          <div class="card-header"><h2><app-icon name="briefcase" /> Datos para transferencia</h2></div>
          <div class="card-body">
            <div class="grid-2">
              <div class="field"><label for="c-bank">Banco</label><input id="c-bank" class="input" [(ngModel)]="f.bankName" maxlength="80" placeholder="Banco de Chile" /></div>
              <div class="field"><label for="c-type">Tipo de cuenta</label>
                <select id="c-type" class="select" [(ngModel)]="f.accountType">
                  <option [ngValue]="null">—</option>
                  @for (t of accountTypes; track t) { <option [ngValue]="t">{{ t }}</option> }
                </select></div>
              <div class="field"><label for="c-acc">Número de cuenta</label><input id="c-acc" class="input" [(ngModel)]="f.accountNumber" maxlength="40" /></div>
              <div class="field"><label for="c-holder">Titular</label><input id="c-holder" class="input" [(ngModel)]="f.accountHolder" maxlength="200" [placeholder]="f.legalName" />
                <span class="hint">Si lo dejas vacío se usa la razón social.</span></div>
              <div class="field"><label for="c-hrut">RUT del titular</label><input id="c-hrut" class="input" [(ngModel)]="f.accountHolderTaxId" maxlength="20" [placeholder]="f.taxId || ''" />
                <span class="hint">Si lo dejas vacío se usa el RUT de la empresa.</span></div>
              <div class="field"><label for="c-pay">Correo para comprobantes</label><input id="c-pay" type="email" class="input" [(ngModel)]="f.paymentEmail" maxlength="200" /></div>
            </div>
            <div class="field mt-2"><label for="c-terms">Condiciones de pago</label>
              <input id="c-terms" class="input" [(ngModel)]="f.paymentTerms" maxlength="500" placeholder="Ej: 30 días desde la emisión de la factura" /></div>
            <label class="check mt-4"><input type="checkbox" [(ngModel)]="f.showOnQuotes" /> Mostrar datos de facturación y transferencia en las cotizaciones</label>
          </div>
        </section>

        <div class="actions mt-4">
          @if (updatedAt()) { <span class="muted small">Actualizado {{ timeAgo(updatedAt()!) }}</span> }
          <span class="spacer"></span>
          <button class="btn btn-primary" (click)="save()" [disabled]="saving()">{{ saving() ? 'Guardando…' : 'Guardar' }}</button>
        </div>
      } @else {
        <div class="card pad"><div class="skeleton" style="width: 60%"></div><div class="skeleton mt-3" style="width: 40%"></div></div>
      }
    </div>
  `,
  styles: `
    .narrow { max-width: 920px; }
    .card-header h2 { display: flex; gap: 8px; align-items: center; }
    .actions { display: flex; align-items: center; gap: 12px; }
  `,
})
export class CompanyPage {
  private api = inject(CompanyApi);
  private toast = inject(ToastService);
  protected form = signal<SaveCompany | null>(null);
  protected updatedAt = signal<string | null>(null);
  protected saving = signal(false);
  protected accountTypes = ACCOUNT_TYPES;
  protected timeAgo = timeAgo;

  constructor() {
    this.api.get().subscribe({
      next: ({ updatedAt, ...c }) => {
        this.form.set(c);
        this.updatedAt.set(updatedAt);
      },
      error: (e) => this.toast.error(errorMessage(e)),
    });
  }

  protected save() {
    const f = this.form();
    if (!f) return;
    if (!f.legalName?.trim()) return this.toast.error('La razón social es obligatoria.');
    this.saving.set(true);
    const clean = (v: string | null) => v?.trim() || null;
    const body: SaveCompany = {
      ...f,
      legalName: f.legalName.trim(),
      ...Object.fromEntries(Object.entries(f).filter(([k, v]) => k !== 'legalName' && typeof v === 'string').map(([k, v]) => [k, clean(v as string)])),
    };
    this.api.save(body).subscribe({
      next: (c) => {
        this.saving.set(false);
        this.updatedAt.set(c.updatedAt);
        this.toast.success('Datos de la empresa guardados. Ya salen en las cotizaciones.');
      },
      error: (e) => {
        this.saving.set(false);
        this.toast.error(errorMessage(e));
      },
    });
  }
}
