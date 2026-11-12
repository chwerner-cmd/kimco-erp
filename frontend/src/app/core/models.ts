// Mirrors the DTOs in backend/src/Kimco.Api/Contracts.

export interface PagedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface UserRef {
  id: string;
  fullName: string;
}

// ---------- Users & roles ----------

export interface AuthUser {
  id: string;
  fullName: string;
  email: string;
  jobTitle: string | null;
  role: string;
  permissions: string[];
}

export interface LoginResponse {
  token: string;
  expiresAt: string;
  user: AuthUser;
}

export interface UserListItem {
  id: string;
  fullName: string;
  email: string;
  jobTitle: string | null;
  phone: string | null;
  roleId: string;
  roleName: string;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface Role {
  id: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  userCount: number;
  permissions: string[];
}

export interface PermissionGroup {
  module: string;
  items: { key: string; name: string; description: string }[];
}

// ---------- CRM ----------

export type LeadStatus = 'New' | 'Contacted' | 'Qualified' | 'Converted' | 'Discarded';
export type LeadSource = 'Web' | 'Phone' | 'Email' | 'Referral' | 'Event' | 'Visit' | 'Other';
export type ClientStatus = 'Prospect' | 'Active' | 'Inactive';
export type ActivityType = 'Note' | 'Visit' | 'Call' | 'Email' | 'Meeting' | 'WhatsApp' | 'StatusChange';
export type FollowUpStatus = 'Pending' | 'Done' | 'Cancelled';
export type Priority = 'Low' | 'Normal' | 'High';

export interface LeadListItem {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  company: string | null;
  subject: string | null;
  source: LeadSource;
  status: LeadStatus;
  assignedTo: UserRef | null;
  createdAt: string;
  nextFollowUpAt: string | null;
}

export interface LeadDetail extends Omit<LeadListItem, 'nextFollowUpAt'> {
  message: string | null;
  sourceDetail: string | null;
  clientId: string | null;
  clientName: string | null;
  activities: Activity[];
  followUps: FollowUp[];
}

export interface SaveLead {
  fullName: string;
  email: string | null;
  phone: string | null;
  company: string | null;
  subject: string | null;
  message: string | null;
  source: LeadSource;
  sourceDetail: string | null;
  assignedToId: string | null;
}

export interface ClientListItem {
  id: string;
  name: string;
  tradeName: string | null;
  taxId: string | null;
  industry: string | null;
  city: string | null;
  status: ClientStatus;
  origin: LeadSource;
  owner: UserRef | null;
  primaryContact: string | null;
  createdAt: string;
  lastActivityAt: string | null;
  nextFollowUpAt: string | null;
}

export interface Contact {
  id: string;
  fullName: string;
  position: string | null;
  email: string | null;
  phone: string | null;
  isPrimary: boolean;
}

export interface SaveClient {
  name: string;
  tradeName: string | null;
  taxId: string | null;
  industry: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  address: string | null;
  city: string | null;
  region: string | null;
  notes: string | null;
  status: ClientStatus;
  origin: LeadSource;
  ownerId: string | null;
}

export interface ClientDetail extends Omit<SaveClient, 'ownerId'> {
  id: string;
  owner: UserRef | null;
  createdAt: string;
  contacts: Contact[];
  activities: Activity[];
  followUps: FollowUp[];
}

export type SaveContact = Omit<Contact, 'id'>;

export interface Activity {
  id: string;
  type: ActivityType;
  subject: string | null;
  body: string;
  occurredAt: string;
  /** null when it came from the website form. */
  author: UserRef | null;
  contactName: string | null;
  quoteId: string | null;
  quoteNumber: number | null;
}

export interface CreateActivity {
  type: ActivityType;
  subject: string | null;
  body: string;
  occurredAt: string | null;
  contactId: string | null;
}

export interface FollowUp {
  id: string;
  title: string;
  notes: string | null;
  dueAt: string;
  priority: Priority;
  status: FollowUpStatus;
  completedAt: string | null;
  outcome: string | null;
  assignedTo: UserRef;
  leadId: string | null;
  clientId: string | null;
  relatedName: string | null;
  quoteId: string | null;
  quoteNumber: number | null;
  companyName: string | null;
  contactName: string | null;
  contactPhone: string | null;
}

export interface NewFollowUp {
  title: string;
  notes: string | null;
  dueAt: string;
  priority: Priority;
  assignedToId: string | null;
}

export interface RegisterVisit {
  clientId: string | null;
  newClient: SaveClient | null;
  newContacts: SaveContact[];
  visitedAt: string;
  subject: string | null;
  notes: string;
  requiresFollowUp: boolean;
  followUp: NewFollowUp | null;
}

export interface Dashboard {
  newLeads: number;
  openLeads: number;
  overdueFollowUps: number;
  todayFollowUps: number;
  activeClients: number;
  prospects: number;
  visitsThisMonth: number;
  agenda: FollowUp[];
  recentLeads: LeadListItem[];
  quotesPending: number;
  jobsInProgress: number;
  appointmentsToday: number;
}
