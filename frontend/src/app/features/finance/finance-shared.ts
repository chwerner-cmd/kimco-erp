import { Component, inject, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { errorMessage } from '../../core/auth';
import { PaymentsApi } from '../../core/sales-api';
import { clp, toDateInput } from '../../core/sales-format';
import { Invoice, InvoiceStatus, PAYMENT_METHODS, PaymentMethod } from '../../core/sales-models';
import { ToastService } from '../../core/toast';
import { Dialog } from '../../shared/ui';

export const INVOICE_STATUS: Record<InvoiceStatus, { label: string; badge: string }> = {
  Pending: { label: 'Por cobrar', badge: 'badge-info' },
  Partial: { label: 'Abono parcial', badge: 'badge-warning' },
  Overdue: { label: 'Vencida', badge: 'badge-danger' },
  Paid: { label: 'Pagada', badge: 'badge-success' },
};

/** Same rule as the server's payments overview. */
export function invoiceStatus(inv: Pick<Invoice, 'balance' | 'paid' | 'dueDate'>): InvoiceStatus {
  if (inv.balance <= 0) return 'Paid';
  if (inv.dueDate && inv.dueDate.slice(0, 10) < toDateInput(new Date())) return 'Overdue';
  return inv.paid > 0 ? 'Partial' : 'Pending';
}

export interface PayTarget {
  id: string;
  number: string;
  balance: number;
  clientName?: string;
}

/** Registers a payment (full or partial) against one invoice. */
@Component({
  selector: 'app-payment-dialog',
  imports: [FormsModule, Dialog],
  template: `
    <app-dialog [open]="!!target()" (closed)="target.set(null)" [title]="'Registrar pago · Factura N° ' + (target()?.number ?? '')" [width]="460"
      [subtitle]="(target()?.clientName ? target()?.clientName + ' · ' : '') + 'Saldo por cobrar ' + clp(target()?.balance ?? 0)">
      @if (error()) { <div class="alert alert-danger mb">{{ error() }}</div> }
      <div class="grid-2">
        <div class="field"><label for="pay-d" class="required">Fecha del pago</label><input id="pay-d" type="date" class="input" [(ngModel)]="date" /></div>
        <div class="field">
          <label for="pay-a" class="required">Monto</label>
          <input id="pay-a" type="number" min="1" class="input" [(ngModel)]="amount" />
          @if (target(); as t) {
            @if (amount && amount < t.balance) { <span class="hint">Abono parcial · quedará {{ clp(t.balance - amount) }}</span> }
            @else { <span class="hint">Paga el total de la factura</span> }
          }
        </div>
        <div class="field">
          <label for="pay-m">Medio de pago</label>
          <select id="pay-m" class="input" [(ngModel)]="method">
            @for (m of methods; track m.value) { <option [value]="m.value">{{ m.label }}</option> }
          </select>
        </div>
        <div class="field"><label for="pay-r">Referencia</label><input id="pay-r" class="input" maxlength="100" [(ngModel)]="reference" placeholder="N° operación, cheque…" /></div>
        <div class="field span-2"><label for="pay-n">Notas</label><textarea id="pay-n" class="input" rows="2" maxlength="1000" [(ngModel)]="notes"></textarea></div>
      </div>
      <div dialog-footer>
        <button class="btn" (click)="target.set(null)">Cancelar</button>
        <button class="btn btn-primary" (click)="save()" [disabled]="busy()">Registrar pago</button>
      </div>
    </app-dialog>
  `,
  styles: `.mb { margin-bottom: 16px; }`,
})
export class PaymentDialog {
  readonly saved = output<void>();
  private api = inject(PaymentsApi);
  private toast = inject(ToastService);

  protected clp = clp;
  protected methods = PAYMENT_METHODS;
  protected target = signal<PayTarget | null>(null);
  protected error = signal('');
  protected busy = signal(false);
  protected date = toDateInput(new Date());
  protected amount: number | null = null;
  protected method: PaymentMethod = 'Transfer';
  protected reference = '';
  protected notes = '';

  open(t: PayTarget) {
    this.date = toDateInput(new Date());
    this.amount = t.balance;
    this.method = 'Transfer';
    this.reference = '';
    this.notes = '';
    this.error.set('');
    this.target.set(t);
  }

  protected save() {
    const t = this.target();
    if (!t) return;
    if (!this.date) return this.error.set('Indica la fecha del pago.');
    const amount = Math.round(Number(this.amount) || 0);
    if (amount <= 0) return this.error.set('Ingresa el monto pagado.');
    if (amount > t.balance) return this.error.set(`El pago no puede superar el saldo (${clp(t.balance)}).`);
    this.busy.set(true);
    this.api.add(t.id, {
      date: this.date, amount, method: this.method, reference: this.reference.trim() || null, notes: this.notes.trim() || null,
    }).subscribe({
      next: () => {
        this.busy.set(false);
        this.target.set(null);
        this.toast.success(amount === t.balance ? `Factura N° ${t.number} pagada.` : `Abono registrado. Saldo ${clp(t.balance - amount)}.`);
        this.saved.emit();
      },
      error: (e) => {
        this.busy.set(false);
        this.error.set(errorMessage(e));
      },
    });
  }
}
