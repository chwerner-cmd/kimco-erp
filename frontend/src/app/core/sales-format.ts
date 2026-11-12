import {
  AppointmentStatus, AppointmentType, FulfillmentMode, JobStage, MovementType, ProductUnit, QuoteStatus, VehicleType,
} from './sales-models';

export const QUOTE_STATUS: Record<QuoteStatus, { label: string; badge: string }> = {
  Draft: { label: 'Borrador', badge: '' },
  Sent: { label: 'Enviada', badge: 'badge-info' },
  Approved: { label: 'Aprobada', badge: 'badge-violet' },
  InProgress: { label: 'En curso', badge: 'badge-warning' },
  Completed: { label: 'Completada', badge: 'badge-success' },
  Rejected: { label: 'Rechazada', badge: 'badge-danger' },
  Cancelled: { label: 'Anulada', badge: '' },
};

export const PRODUCT_UNIT: Record<ProductUnit, { label: string; short: string }> = {
  Unit: { label: 'Unidad', short: 'un.' },
  Wheel: { label: 'Por rueda', short: 'ruedas' },
  Vehicle: { label: 'Por vehículo', short: 'vehíc.' },
  Liter: { label: 'Litro', short: 'L' },
  Kit: { label: 'Kit', short: 'kits' },
  Service: { label: 'Servicio', short: 'serv.' },
};

export const VEHICLE_TYPE: Record<VehicleType, string> = {
  Car: 'Auto / SUV',
  Pickup: 'Camioneta',
  Truck: 'Camión',
  Bus: 'Bus',
  Machinery: 'Maquinaria',
  Motorcycle: 'Moto',
  Trailer: 'Remolque / rampla',
  Other: 'Otro',
};

export const MOVEMENT_TYPE: Record<MovementType, { label: string; icon: string; direction: 'in' | 'out' | 'none'; hint: string }> = {
  PickupAtClient: { label: 'Retiro en cliente', icon: 'arrow-right', direction: 'in', hint: 'Retiramos los neumáticos donde el cliente.' },
  ReceivedAtWorkshop: { label: 'Recepción en taller', icon: 'inbox', direction: 'in', hint: 'El cliente los deja en nuestro taller.' },
  WorkOnSite: { label: 'Trabajo en terreno', icon: 'map-pin', direction: 'none', hint: 'Trabajamos en las instalaciones del cliente.' },
  DeliveredToClient: { label: 'Entrega al cliente', icon: 'send', direction: 'out', hint: 'Llevamos los neumáticos de vuelta al cliente.' },
  CollectedAtWorkshop: { label: 'Cliente retira en taller', icon: 'check-circle', direction: 'out', hint: 'El cliente los retira en nuestro taller.' },
};

export const APPOINTMENT_TYPE: Record<AppointmentType, { label: string; icon: string; movement: MovementType }> = {
  Pickup: { label: 'Retiro', icon: 'arrow-right', movement: 'PickupAtClient' },
  Delivery: { label: 'Entrega', icon: 'send', movement: 'DeliveredToClient' },
  OnSiteWork: { label: 'Trabajo en terreno', icon: 'map-pin', movement: 'WorkOnSite' },
  WorkshopDropOff: { label: 'Cliente deja en taller', icon: 'inbox', movement: 'ReceivedAtWorkshop' },
  Visit: { label: 'Visita', icon: 'users', movement: 'WorkOnSite' },
};

export const APPOINTMENT_STATUS: Record<AppointmentStatus, { label: string; badge: string }> = {
  Scheduled: { label: 'Agendada', badge: 'badge-info' },
  Confirmed: { label: 'Confirmada', badge: 'badge-violet' },
  Done: { label: 'Realizada', badge: 'badge-success' },
  Cancelled: { label: 'Cancelada', badge: '' },
  NoShow: { label: 'No se realizó', badge: 'badge-danger' },
};

/** Common positions, in the order a technician walks around a vehicle. */
export const WHEEL_POSITIONS = [
  'Delantera izquierda', 'Delantera derecha', 'Trasera izquierda', 'Trasera derecha',
  'Trasera izq. interior', 'Trasera der. interior', 'Eje 3 izquierda', 'Eje 3 derecha', 'Repuesto',
];

const clpFormat = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 });
const numFormat = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 });

/** $1.234.567 */
export function clp(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : clpFormat.format(value);
}

export function num(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : numFormat.format(value);
}

/** Mirrors QuoteMath on the server so the editor shows the same totals before saving. */
export function lineTotal(l: { quantity: number; unitPrice: number; discountPercent: number }): number {
  return Math.round((l.quantity || 0) * (l.unitPrice || 0) * (1 - (l.discountPercent || 0) / 100));
}

/** yyyy-mm-dd in local time, for <input type="date">. */
export function toDateInput(d: Date | string | null | undefined): string {
  if (!d) return '';
  const x = typeof d === 'string' ? new Date(d) : d;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
}

export function quoteCode(n: number): string {
  return `COT-${String(n).padStart(6, '0')}`;
}

export const FULFILLMENT: Record<FulfillmentMode, { label: string; hint: string }> = {
  Pickup: { label: 'Retiro en cliente', hint: 'Kimco retira los neumáticos y los devuelve.' },
  DropOff: { label: 'Cliente deja en taller', hint: 'El cliente trae los neumáticos y los retira en el taller.' },
};

/** Documents a client may require to start a job (OC, SOLPED…). Must match the API list. */
export const CUSTOMER_DOC_TYPES = ['Orden de compra', 'SOLPED', 'HES', 'Contrato', 'Otro'];

/**
 * Where an accepted job stands (computed by the API). `field` is the text for the field app, `erp` for the office.
 */
export const JOB_STAGE: Record<JobStage, { label: string; badge: string; icon: string; erp: string; field: string }> = {
  ToPickUp: { label: 'Por retirar', badge: 'badge-info', icon: 'calendar-check',
    erp: 'Agenda el retiro de los neumáticos donde el cliente.',
    field: 'Ve donde el cliente y registra el retiro: cantidad, quién entrega y fotos.' },
  AwaitingDropOff: { label: 'Esperando neumáticos', badge: 'badge-info', icon: 'inbox',
    erp: 'El cliente traerá los neumáticos al taller. Al recibirlos, registra la recepción con el conteo y fotos.',
    field: 'Cuando el cliente llegue, registra la recepción en taller: cantidad, quién entrega y fotos.' },
  InWorkshop: { label: 'En taller', badge: 'badge-warning', icon: 'refresh',
    erp: 'Sellado y aplicación en proceso. Al terminar, cierra el trabajo con las cantidades finales y los materiales usados.',
    field: 'Registra cada rueda trabajada con sus fotos. Al terminar, cierra el trabajo de taller con las cantidades finales y los materiales.' },
  ReadyToDeliver: { label: 'Listo para entregar', badge: 'badge-brand', icon: 'send',
    erp: 'Trabajo terminado. Coordina la entrega y regístrala al devolver los neumáticos.',
    field: 'Entrega los neumáticos y registra la entrega: cantidad, quién recibe y fotos.' },
  ToInvoice: { label: 'Por facturar', badge: 'badge-violet', icon: 'note',
    erp: 'Neumáticos entregados. Emite la factura por el total final y adjunta el PDF para cerrar.',
    field: 'Entregado. No queda nada por hacer en terreno.' },
  Closed: { label: 'Cerrado', badge: 'badge-success', icon: 'check-circle',
    erp: 'Trabajo facturado y cerrado.', field: 'Trabajo cerrado.' },
};

/** Steps of the job path shown in the quote, by fulfillment mode. */
export function jobSteps(mode: FulfillmentMode | null | undefined): { stage: JobStage; label: string }[] {
  return [
    mode === 'DropOff' ? { stage: 'AwaitingDropOff', label: 'Recepción en taller' } : { stage: 'ToPickUp', label: 'Retiro en cliente' },
    { stage: 'InWorkshop', label: 'Taller' },
    { stage: 'ReadyToDeliver', label: mode === 'DropOff' ? 'Cliente retira' : 'Entrega' },
    { stage: 'ToInvoice', label: 'Factura' },
  ];
}

export const STAGE_ORDER: JobStage[] = ['ToPickUp', 'AwaitingDropOff', 'InWorkshop', 'ReadyToDeliver', 'ToInvoice', 'Closed'];
