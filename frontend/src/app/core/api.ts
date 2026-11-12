import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, shareReplay } from 'rxjs';
import {
  Activity, ClientDetail, ClientListItem, ClientStatus, Contact, CreateActivity, Dashboard, FollowUp, FollowUpStatus,
  LeadDetail, LeadListItem, LeadStatus, NewFollowUp, PagedResult, PermissionGroup, RegisterVisit, Role, SaveClient,
  SaveContact, SaveLead, UserListItem, UserRef,
} from './models';

/** Drops null/undefined/'' so they don't end up as "?q=" in the URL. */
function params(obj: Record<string, unknown>): HttpParams {
  let p = new HttpParams();
  for (const [k, v] of Object.entries(obj)) {
    if (v !== null && v !== undefined && v !== '') p = p.set(k, String(v));
  }
  return p;
}

@Injectable({ providedIn: 'root' })
export class UsersApi {
  private http = inject(HttpClient);
  private lookup$?: Observable<UserRef[]>;

  list(q: { q?: string; roleId?: string; active?: boolean | null; page?: number; pageSize?: number }) {
    return this.http.get<PagedResult<UserListItem>>('/api/users', { params: params(q) });
  }
  create(body: unknown) {
    return this.http.post<UserListItem>('/api/users', body);
  }
  update(id: string, body: unknown) {
    this.lookup$ = undefined;
    return this.http.put<void>(`/api/users/${id}`, body);
  }
  resetPassword(id: string, newPassword: string) {
    return this.http.post<void>(`/api/users/${id}/reset-password`, { newPassword });
  }
  /** Active users for assignment pickers; cached for the session. */
  lookup() {
    return (this.lookup$ ??= this.http.get<UserRef[]>('/api/users/lookup').pipe(shareReplay(1)));
  }
}

@Injectable({ providedIn: 'root' })
export class RolesApi {
  private http = inject(HttpClient);

  list() {
    return this.http.get<Role[]>('/api/roles');
  }
  catalog() {
    return this.http.get<PermissionGroup[]>('/api/roles/permissions');
  }
  create(body: { name: string; description: string | null; permissions: string[] }) {
    return this.http.post<Role>('/api/roles', body);
  }
  update(id: string, body: { name: string; description: string | null; permissions: string[] }) {
    return this.http.put<void>(`/api/roles/${id}`, body);
  }
  delete(id: string) {
    return this.http.delete<void>(`/api/roles/${id}`);
  }
}

@Injectable({ providedIn: 'root' })
export class LeadsApi {
  private http = inject(HttpClient);

  list(q: { q?: string; status?: LeadStatus | null; unassigned?: boolean; page?: number; pageSize?: number }) {
    return this.http.get<PagedResult<LeadListItem>>('/api/leads', { params: params(q) });
  }
  summary() {
    return this.http.get<Record<LeadStatus, number>>('/api/leads/summary');
  }
  get(id: string) {
    return this.http.get<LeadDetail>(`/api/leads/${id}`);
  }
  create(body: SaveLead) {
    return this.http.post<LeadDetail>('/api/leads', body);
  }
  update(id: string, body: SaveLead) {
    return this.http.put<void>(`/api/leads/${id}`, body);
  }
  changeStatus(id: string, status: LeadStatus, comment: string | null) {
    return this.http.post<void>(`/api/leads/${id}/status`, { status, comment });
  }
  assign(id: string, userId: string | null) {
    return this.http.post<void>(`/api/leads/${id}/assign`, { userId });
  }
  addActivity(id: string, body: CreateActivity) {
    return this.http.post<Activity>(`/api/leads/${id}/activities`, body);
  }
  convert(id: string, body: { existingClientId: string | null; clientName: string | null; taxId: string | null }) {
    return this.http.post<{ clientId: string }>(`/api/leads/${id}/convert`, body);
  }
}

@Injectable({ providedIn: 'root' })
export class ClientsApi {
  private http = inject(HttpClient);

  list(q: { q?: string; status?: ClientStatus | null; followUp?: string | null; page?: number; pageSize?: number }) {
    return this.http.get<PagedResult<ClientListItem>>('/api/clients', { params: params(q) });
  }
  get(id: string) {
    return this.http.get<ClientDetail>(`/api/clients/${id}`);
  }
  create(body: SaveClient) {
    return this.http.post<ClientDetail>('/api/clients', body);
  }
  update(id: string, body: SaveClient) {
    return this.http.put<void>(`/api/clients/${id}`, body);
  }
  registerVisit(body: RegisterVisit) {
    return this.http.post<{ clientId: string }>('/api/clients/visit', body);
  }
  addActivity(id: string, body: CreateActivity) {
    return this.http.post<Activity>(`/api/clients/${id}/activities`, body);
  }
  addContact(id: string, body: SaveContact) {
    return this.http.post<Contact>(`/api/clients/${id}/contacts`, body);
  }
  updateContact(id: string, contactId: string, body: SaveContact) {
    return this.http.put<void>(`/api/clients/${id}/contacts/${contactId}`, body);
  }
  deleteContact(id: string, contactId: string) {
    return this.http.delete<void>(`/api/clients/${id}/contacts/${contactId}`);
  }
}

@Injectable({ providedIn: 'root' })
export class FollowUpsApi {
  private http = inject(HttpClient);

  list(q: { status: FollowUpStatus; mine?: boolean; assignedToId?: string | null }) {
    return this.http.get<FollowUp[]>('/api/followups', { params: params(q) });
  }
  create(body: NewFollowUp & { leadId: string | null; clientId: string | null; quoteId?: string | null }) {
    return this.http.post<FollowUp>('/api/followups', body);
  }
  update(id: string, body: NewFollowUp) {
    return this.http.put<void>(`/api/followups/${id}`, body);
  }
  complete(id: string, outcome: string | null, next: NewFollowUp | null) {
    return this.http.post<void>(`/api/followups/${id}/complete`, { outcome, next });
  }
  cancel(id: string) {
    return this.http.post<void>(`/api/followups/${id}/cancel`, {});
  }
}

export interface WebFormInfo {
  endpoint: string;
  configured: boolean;
  apiKey: string;
  allowedOrigins: string[];
  thankYouUrl: string | null;
  leadsLast30Days: number;
  lastLeadAt: string | null;
}

@Injectable({ providedIn: 'root' })
export class IntegrationsApi {
  private http = inject(HttpClient);

  webForm() {
    return this.http.get<WebFormInfo>('/api/integrations/web-form');
  }
  /** Sends a test lead exactly like the website would. */
  sendTest(endpointKey: string, body: Record<string, string>) {
    return this.http.post<{ ok: boolean; message: string }>('/api/public/leads', body, { headers: { 'X-Api-Key': endpointKey } });
  }
}

@Injectable({ providedIn: 'root' })
export class DashboardApi {
  private http = inject(HttpClient);

  get() {
    return this.http.get<Dashboard>('/api/dashboard', {
      params: params({ tzOffsetMinutes: new Date().getTimezoneOffset() }),
    });
  }
}
