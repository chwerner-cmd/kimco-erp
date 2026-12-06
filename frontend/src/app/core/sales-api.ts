import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, shareReplay } from 'rxjs';
import { Activity, CreateActivity, PagedResult } from './models';
import {
  Appointment, AppointmentStatus, ClientReportRow, ClientWork, CloseWork, CreateMovement, FieldHome, FulfillmentMode, JobWork,
  Movement, Photo,
  Expense, PaymentsOverview, CreatePayment,
  Product, QuoteDetail, QuoteListItem, QuoteStatus, SaveAppointment, SaveProduct, SaveQuote, SaveVehicle, SaveWheel,
  Vehicle, WheelRecord,
} from './sales-models';

function params(obj: Record<string, unknown>): HttpParams {
  let p = new HttpParams();
  for (const [k, v] of Object.entries(obj)) {
    if (v !== null && v !== undefined && v !== '') p = p.set(k, String(v));
  }
  return p;
}

export interface InvoiceForm {
  number: string;
  date: string;
  amount: number;
  dueDate: string | null;
  notes: string | null;
  file: File | null;
  /** The partial delivery (avance) this invoice bills. */
  batchId?: string | null;
}

function invoiceForm(d: InvoiceForm): FormData {
  const f = new FormData();
  f.append('number', d.number);
  f.append('date', d.date);
  f.append('amount', String(d.amount));
  if (d.dueDate) f.append('dueDate', d.dueDate);
  if (d.notes) f.append('notes', d.notes);
  if (d.file) f.append('file', d.file, d.file.name);
  if (d.batchId) f.append('batchId', d.batchId);
  return f;
}

function fileForm(file: Blob, name: string): FormData {
  const f = new FormData();
  f.append('file', file, name);
  return f;
}

@Injectable({ providedIn: 'root' })
export class ProductsApi {
  private http = inject(HttpClient);
  private active$?: Observable<Product[]>;

  list(q: { q?: string; active?: boolean | null } = {}) {
    return this.http.get<Product[]>('/api/products', { params: params(q) });
  }
  /** Active catalog, cached for pickers. */
  active() {
    return (this.active$ ??= this.http.get<Product[]>('/api/products', { params: params({ active: true }) }).pipe(shareReplay(1)));
  }
  create(body: SaveProduct) {
    this.active$ = undefined;
    return this.http.post<Product>('/api/products', body);
  }
  update(id: string, body: SaveProduct) {
    this.active$ = undefined;
    return this.http.put<void>(`/api/products/${id}`, body);
  }
}

@Injectable({ providedIn: 'root' })
export class VehiclesApi {
  private http = inject(HttpClient);

  list(clientId: string) {
    return this.http.get<Vehicle[]>(`/api/clients/${clientId}/vehicles`);
  }
  create(clientId: string, body: SaveVehicle) {
    return this.http.post<Vehicle>(`/api/clients/${clientId}/vehicles`, body);
  }
  update(clientId: string, id: string, body: SaveVehicle) {
    return this.http.put<void>(`/api/clients/${clientId}/vehicles/${id}`, body);
  }
}

@Injectable({ providedIn: 'root' })
export class QuotesApi {
  private http = inject(HttpClient);

  list(q: { q?: string; status?: QuoteStatus | null; clientId?: string; open?: boolean; partial?: boolean; page?: number; pageSize?: number }) {
    return this.http.get<PagedResult<QuoteListItem>>('/api/quotes', { params: params(q) });
  }
  summary() {
    return this.http.get<Record<QuoteStatus | 'Partial', number>>('/api/quotes/summary');
  }
  get(id: string) {
    return this.http.get<QuoteDetail>(`/api/quotes/${id}`);
  }
  create(body: SaveQuote) {
    return this.http.post<QuoteDetail>('/api/quotes', body);
  }
  update(id: string, body: SaveQuote) {
    return this.http.put<void>(`/api/quotes/${id}`, body);
  }
  changeStatus(id: string, status: QuoteStatus, comment: string | null) {
    return this.http.post<void>(`/api/quotes/${id}/status`, { status, comment });
  }
  addInvoice(id: string, data: InvoiceForm) {
    return this.http.post<void>(`/api/quotes/${id}/invoices`, invoiceForm(data));
  }
  updateInvoice(invoiceId: string, data: InvoiceForm) {
    return this.http.put<void>(`/api/invoices/${invoiceId}`, invoiceForm(data));
  }
  deleteInvoice(invoiceId: string) {
    return this.http.delete<void>(`/api/invoices/${invoiceId}`);
  }
  saveExpenses(id: string, expenses: Expense[]) {
    return this.http.put<void>(`/api/quotes/${id}/expenses`, { expenses });
  }
  accept(id: string, fulfillment: FulfillmentMode, docType: string | null, docNumber: string | null, comment: string | null, file: File | null) {
    const f = new FormData();
    f.append('fulfillment', fulfillment);
    if (docType) f.append('docType', docType);
    if (docNumber) f.append('docNumber', docNumber);
    if (comment) f.append('comment', comment);
    if (file) f.append('file', file, file.name);
    return this.http.post<void>(`/api/quotes/${id}/accept`, f);
  }
  closeWork(id: string, body: CloseWork) {
    return this.http.post<void>(`/api/quotes/${id}/close-work`, body);
  }
  /** Partial delivery (avance): same body as the workshop close, quantities of this batch only. */
  createBatch(id: string, body: CloseWork) {
    return this.http.post<{ id: string; number: number }>(`/api/quotes/${id}/batches`, body);
  }
  /** Turns a premature final close into batch N° 1 (the OC stays open). */
  closeToBatch(id: string) {
    return this.http.post<{ id: string; number: number }>(`/api/quotes/${id}/close-work/to-batch`, {});
  }
  updateBatch(batchId: string, body: CloseWork) {
    return this.http.put<void>(`/api/batches/${batchId}`, body);
  }
  deleteBatch(batchId: string) {
    return this.http.delete<void>(`/api/batches/${batchId}`);
  }
  reopenWork(id: string) {
    return this.http.delete<void>(`/api/quotes/${id}/close-work`);
  }
  addActivity(id: string, body: CreateActivity) {
    return this.http.post<Activity>(`/api/quotes/${id}/activities`, body);
  }
  delete(id: string) {
    return this.http.delete<void>(`/api/quotes/${id}`);
  }
}

@Injectable({ providedIn: 'root' })
export class WorkApi {
  private http = inject(HttpClient);

  work(quoteId: string) {
    return this.http.get<JobWork>(`/api/quotes/${quoteId}/work`);
  }
  addWheel(quoteId: string, body: SaveWheel) {
    return this.http.post<WheelRecord>(`/api/quotes/${quoteId}/wheels`, body);
  }
  updateWheel(id: string, body: SaveWheel) {
    return this.http.put<WheelRecord>(`/api/wheels/${id}`, body);
  }
  deleteWheel(id: string) {
    return this.http.delete<void>(`/api/wheels/${id}`);
  }
  addWheelPhoto(id: string, photo: Blob, name: string) {
    return this.http.post<Photo>(`/api/wheels/${id}/photos`, fileForm(photo, name));
  }
  addMovement(quoteId: string, body: CreateMovement) {
    return this.http.post<Movement>(`/api/quotes/${quoteId}/movements`, body);
  }
  deleteMovement(id: string) {
    return this.http.delete<void>(`/api/movements/${id}`);
  }
  addMovementPhoto(id: string, photo: Blob, name: string) {
    return this.http.post<Photo>(`/api/movements/${id}/photos`, fileForm(photo, name));
  }
  deletePhoto(id: string) {
    return this.http.delete<void>(`/api/photos/${id}`);
  }
}

@Injectable({ providedIn: 'root' })
export class AppointmentsApi {
  private http = inject(HttpClient);

  list(q: { from?: string; to?: string; assignedToId?: string | null; clientId?: string; quoteId?: string; includeCancelled?: boolean }) {
    return this.http.get<Appointment[]>('/api/appointments', { params: params(q) });
  }
  create(body: SaveAppointment) {
    return this.http.post<Appointment>('/api/appointments', body);
  }
  update(id: string, body: SaveAppointment) {
    return this.http.put<Appointment>(`/api/appointments/${id}`, body);
  }
  changeStatus(id: string, status: AppointmentStatus) {
    return this.http.post<void>(`/api/appointments/${id}/status`, { status });
  }
}

@Injectable({ providedIn: 'root' })
export class FieldApi {
  private http = inject(HttpClient);

  home() {
    return this.http.get<FieldHome>('/api/field/home');
  }
}

@Injectable({ providedIn: 'root' })
export class ReportsApi {
  private http = inject(HttpClient);

  clients(q: { from?: string | null; to?: string | null } = {}) {
    return this.http.get<ClientReportRow[]>('/api/reports/clients', { params: params(q) });
  }
  clientWork(clientId: string) {
    return this.http.get<ClientWork>(`/api/clients/${clientId}/work`);
  }
}

@Injectable({ providedIn: 'root' })
export class PaymentsApi {
  private http = inject(HttpClient);

  overview(status: 'pending' | 'paid' | 'all', q: string) {
    return this.http.get<PaymentsOverview>('/api/payments/overview', { params: params({ status, q }) });
  }
  add(invoiceId: string, body: CreatePayment) {
    return this.http.post<void>(`/api/invoices/${invoiceId}/payments`, body);
  }
  delete(paymentId: string) {
    return this.http.delete<void>(`/api/payments/${paymentId}`);
  }
}
