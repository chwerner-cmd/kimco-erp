import { Component, input } from '@angular/core';
import { Company, hasBankData } from '../../core/company';

/**
 * Printed box with KIMCO's billing and bank data (from Administración → Empresa), so the client can
 * register us as a supplier and pay by transfer. Used on the printable quote and the work report.
 */
@Component({
  selector: 'app-supplier-data',
  template: `
    @let c = company();
    <section class="supplier">
      <div>
        <div class="label">Datos de facturación (registro de proveedor)</div>
        <div class="strong">{{ c.legalName }}</div>
        @if (c.taxId) { <div>RUT {{ c.taxId }}</div> }
        @if (c.activity) { <div>Giro: {{ c.activity }}</div> }
        @if (c.address) { <div>{{ c.address }}{{ c.city ? ', ' + c.city : '' }}</div> }
        @if (c.billingEmail) { <div>Facturación: {{ c.billingEmail }}</div> }
        @if (c.phone) { <div>Teléfono: {{ c.phone }}</div> }
      </div>
      @if (bank()) {
        <div>
          <div class="label">Datos para transferencia</div>
          <div class="strong">{{ c.bankName }}</div>
          <div>{{ c.accountType || 'Cuenta' }} N° {{ c.accountNumber }}</div>
          <div>Titular: {{ c.accountHolder || c.legalName }}</div>
          @if (c.accountHolderTaxId || c.taxId) { <div>RUT: {{ c.accountHolderTaxId || c.taxId }}</div> }
          @if (c.paymentEmail) { <div>Comprobantes a: {{ c.paymentEmail }}</div> }
        </div>
      }
      @if (c.paymentTerms) { <div class="terms"><span class="label">Condiciones de pago</span> {{ c.paymentTerms }}</div> }
    </section>
  `,
  styles: `
    .supplier { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 24px; margin-top: 22px; padding: 12px 14px; border: 1px solid #e5e7eb;
      border-left: 4px solid #f26b0f; border-radius: 6px; background: #fafafa; break-inside: avoid; }
    .label { font-size: 10.5px; text-transform: uppercase; letter-spacing: .08em; color: #64748b; font-weight: 700; margin-bottom: 2px; }
    .strong { font-weight: 700; }
    .terms { grid-column: 1 / -1; border-top: 1px solid #e5e7eb; padding-top: 6px; margin-top: 4px; }
    .terms .label { display: inline; margin-right: 6px; }
    @media (max-width: 720px) { .supplier { grid-template-columns: 1fr; } }
  `,
})
export class SupplierData {
  readonly company = input.required<Company>();
  protected bank = () => hasBankData(this.company());
}
