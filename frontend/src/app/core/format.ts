import { ActivityType, ClientStatus, LeadSource, LeadStatus, Priority } from './models';

type Option<T> = { value: T; label: string };

export const LEAD_STATUS: Record<LeadStatus, { label: string; badge: string }> = {
  New: { label: 'Nuevo', badge: 'badge-info' },
  Contacted: { label: 'Contactado', badge: 'badge-violet' },
  Qualified: { label: 'Calificado', badge: 'badge-warning' },
  Converted: { label: 'Convertido', badge: 'badge-success' },
  Discarded: { label: 'Descartado', badge: '' },
};

export const LEAD_SOURCE: Record<LeadSource, string> = {
  Web: 'Sitio web',
  Phone: 'Teléfono',
  Email: 'Correo',
  Referral: 'Referido',
  Event: 'Feria / evento',
  Visit: 'Visita en terreno',
  Other: 'Otro',
};

export const CLIENT_STATUS: Record<ClientStatus, { label: string; badge: string }> = {
  Prospect: { label: 'Prospecto', badge: 'badge-warning' },
  Active: { label: 'Activo', badge: 'badge-success' },
  Inactive: { label: 'Inactivo', badge: '' },
};

export const ACTIVITY_TYPE: Record<ActivityType, { label: string; icon: string }> = {
  Note: { label: 'Nota', icon: 'note' },
  Visit: { label: 'Visita', icon: 'map-pin' },
  Call: { label: 'Llamada', icon: 'phone' },
  Email: { label: 'Correo', icon: 'mail' },
  Meeting: { label: 'Reunión', icon: 'users' },
  WhatsApp: { label: 'WhatsApp', icon: 'message' },
  StatusChange: { label: 'Cambio de estado', icon: 'refresh' },
};

export const PRIORITY: Record<Priority, { label: string; badge: string }> = {
  Low: { label: 'Baja', badge: '' },
  Normal: { label: 'Normal', badge: 'badge-info' },
  High: { label: 'Alta', badge: 'badge-danger' },
};

export function options<K extends string>(map: Record<K, string | { label: string }>): Option<K>[] {
  return (Object.keys(map) as K[]).map((value) => {
    const v = map[value];
    return { value, label: typeof v === 'string' ? v : v.label };
  });
}

/** Activity types a person can log manually (StatusChange is system-generated). */
export const LOGGABLE_ACTIVITIES = options(ACTIVITY_TYPE).filter((o) => o.value !== 'StatusChange');

export const CHILE_REGIONS = [
  'Arica y Parinacota', 'Tarapacá', 'Antofagasta', 'Atacama', 'Coquimbo', 'Valparaíso', 'Metropolitana',
  "O'Higgins", 'Maule', 'Ñuble', 'Biobío', 'La Araucanía', 'Los Ríos', 'Los Lagos', 'Aysén', 'Magallanes',
];

// ---------- Dates ----------

const dayMs = 86_400_000;

function startOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Whole calendar days from today (negative = past). */
export function daysFromToday(iso: string): number {
  return Math.round((startOfDay(new Date(iso)).getTime() - startOfDay(new Date()).getTime()) / dayMs);
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('es-CL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' });
}

/** "Hoy 15:00", "Mañana", "Hace 3 días", "En 5 días"... — how people talk about due dates. */
export function relativeDay(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = daysFromToday(iso);
  if (d === 0) return `Hoy ${formatTime(iso)}`;
  if (d === 1) return 'Mañana';
  if (d === -1) return 'Ayer';
  if (d < 0) return `Hace ${-d} días`;
  if (d < 7) return `En ${d} días`;
  return formatDate(iso);
}

/** "hace 5 min", "hace 2 h", or the date for older items. */
export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return '—';
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (mins < 1) return 'ahora';
  if (mins < 60) return `hace ${mins} min`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.round(hours / 24);
  if (days < 7) return `hace ${days} d`;
  return formatDate(iso);
}

/** Value for <input type="datetime-local"> in local time. */
export function toLocalInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Converts a datetime-local value back to ISO (UTC) for the API. */
export function fromLocalInput(value: string): string {
  return new Date(value).toISOString();
}

/** Tomorrow at 10:00 local — sensible default for "next follow-up". */
export function defaultFollowUpDate(daysAhead = 1): string {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  d.setHours(10, 0, 0, 0);
  return toLocalInput(d);
}

export function initials(name: string | null | undefined): string {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

/** Formats a Chilean RUT as 12.345.678-9 while typing. */
export function formatRut(value: string): string {
  const clean = value.replace(/[^0-9kK]/g, '').toUpperCase();
  if (clean.length < 2) return clean;
  const body = clean.slice(0, -1).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${body}-${clean.slice(-1)}`;
}

/** Validates the RUT check digit (módulo 11). Empty values are valid (field is optional). */
export function isValidRut(value: string | null | undefined): boolean {
  if (!value) return true;
  const clean = value.replace(/[^0-9kK]/g, '').toUpperCase();
  if (clean.length < 2) return false;
  const body = clean.slice(0, -1);
  let sum = 0;
  let mul = 2;
  for (let i = body.length - 1; i >= 0; i--) {
    sum += Number(body[i]) * mul;
    mul = mul === 7 ? 2 : mul + 1;
  }
  const res = 11 - (sum % 11);
  const dv = res === 11 ? '0' : res === 10 ? 'K' : String(res);
  return dv === clean.slice(-1);
}
