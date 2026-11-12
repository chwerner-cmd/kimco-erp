import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, shareReplay, tap } from 'rxjs';

/** KIMCO's own billing and bank data (Administración → Empresa), printed on quotes and reports. */
export interface Company {
  legalName: string;
  tradeName: string | null;
  taxId: string | null;
  activity: string | null;
  address: string | null;
  city: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  billingEmail: string | null;
  bankName: string | null;
  accountType: string | null;
  accountNumber: string | null;
  accountHolder: string | null;
  accountHolderTaxId: string | null;
  paymentEmail: string | null;
  paymentTerms: string | null;
  showOnQuotes: boolean;
  updatedAt: string | null;
}

export type SaveCompany = Omit<Company, 'updatedAt'>;

export const ACCOUNT_TYPES = ['Cuenta corriente', 'Cuenta vista', 'Cuenta RUT', 'Cuenta de ahorro'];

@Injectable({ providedIn: 'root' })
export class CompanyApi {
  private http = inject(HttpClient);
  private cached?: Observable<Company>;

  /** Cached for the session: it rarely changes and every printed document needs it. */
  get(): Observable<Company> {
    return (this.cached ??= this.http.get<Company>('/api/company').pipe(shareReplay(1)));
  }

  save(body: SaveCompany) {
    return this.http.put<Company>('/api/company', body).pipe(tap(() => (this.cached = undefined)));
  }
}

/** Contact line for document headers, e.g. "www.kimco.cl · contacto@kimco.cl · +56 9 …". */
export function companyContact(c: Company) {
  return [c.website, c.email, c.phone].filter(Boolean).join(' · ');
}

export function hasBankData(c: Company) {
  return !!(c.bankName && c.accountNumber);
}
