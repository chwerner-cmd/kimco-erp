// Mirrors backend/src/Kimco.Api/Contracts/SalesContracts.cs.
import { Activity, Contact, FollowUp, UserRef } from './models';

export type ProductUnit = 'Unit' | 'Wheel' | 'Vehicle' | 'Liter' | 'Kit' | 'Service';
export type QuoteStatus = 'Draft' | 'Sent' | 'Approved' | 'Rejected' | 'InProgress' | 'Completed' | 'Cancelled';
export type VehicleType = 'Car' | 'Pickup' | 'Truck' | 'Bus' | 'Machinery' | 'Motorcycle' | 'Trailer' | 'Other';
export type MovementType = 'PickupAtClient' | 'ReceivedAtWorkshop' | 'WorkOnSite' | 'DeliveredToClient' | 'CollectedAtWorkshop';
export type AppointmentType = 'Pickup' | 'Delivery' | 'OnSiteWork' | 'WorkshopDropOff' | 'Visit';
export type AppointmentStatus = 'Scheduled' | 'Confirmed' | 'Done' | 'Cancelled' | 'NoShow';

export interface Product {
  id: string;
  code: string;
  name: string;
  description: string | null;
  unit: ProductUnit;
  unitPrice: number;
  countsWheels: boolean;
  wheelsPerUnit: number;
  isActive: boolean;
}
export type SaveProduct = Omit<Product, 'id'>;

export interface Vehicle {
  id: string;
  clientId: string;
  plate: string;
  type: VehicleType;
  brand: string | null;
  model: string | null;
  year: number | null;
  wheelCount: number;
  notes: string | null;
  wheelsDone: number;
}
export type SaveVehicle = Omit<Vehicle, 'id' | 'clientId' | 'wheelsDone'>;

export interface ClientRef {
  id: string;
  name: string;
  tradeName: string | null;
  taxId: string | null;
  address: string | null;
  city: string | null;
  email: string | null;
  phone: string | null;
}

export interface QuoteListItem {
  id: string;
  number: number;
  code: string;
  clientId: string;
  clientName: string;
  title: string | null;
  status: QuoteStatus;
  issueDate: string;
  validUntil: string | null;
  total: number;
  expectedWheels: number;
  wheelsDone: number;
  owner: UserRef | null;
  invoiceNumber: string | null;
  nextAppointmentAt: string | null;
  stage: JobStage | null;
  /** Partial deliveries (avances) closed so far. */
  batchCount: number;
}

export interface QuoteLine {
  id?: string;
  productId: string | null;
  description: string;
  quantity: number;
  unit?: ProductUnit;
  unitPrice: number;
  discountPercent: number;
  lineTotal?: number;
  wheels?: number;
  finalQuantity?: number | null;
  finalLineTotal?: number | null;
}

export type FulfillmentMode = 'Pickup' | 'DropOff';
export type JobStage = 'ToPickUp' | 'AwaitingDropOff' | 'InWorkshop' | 'ReadyToDeliver' | 'ToInvoice' | 'Closed';

export interface Acceptance {
  fulfillment: FulfillmentMode;
  docType: string | null;
  docNumber: string | null;
  fileUrl: string | null;
  fileName: string | null;
}

export interface QuoteMaterial {
  id?: string;
  description: string;
  quantity: number;
  unit: string | null;
}

export interface WorkClose {
  doneAt: string;
  doneBy: UserRef | null;
  notes: string | null;
  finalSubtotal: number;
  finalTax: number;
  finalTotal: number;
  materials: QuoteMaterial[];
}

export interface CloseWork {
  lines: { lineId: string; finalQuantity: number }[];
  materials: QuoteMaterial[];
  notes: string | null;
}

export type PaymentMethod = 'Transfer' | 'Check' | 'Cash' | 'Card' | 'Other';

export const PAYMENT_METHODS: { value: PaymentMethod; label: string }[] = [
  { value: 'Transfer', label: 'Transferencia' },
  { value: 'Check', label: 'Cheque' },
  { value: 'Cash', label: 'Efectivo' },
  { value: 'Card', label: 'Tarjeta' },
  { value: 'Other', label: 'Otro' },
];

export const paymentMethodLabel = (m: PaymentMethod) => PAYMENT_METHODS.find((x) => x.value === m)?.label ?? m;

export interface Payment {
  id: string;
  invoiceId: string;
  date: string;
  amount: number;
  method: PaymentMethod;
  reference: string | null;
  notes: string | null;
  registeredBy: UserRef | null;
}

export interface Invoice {
  id: string;
  number: string;
  date: string;
  dueDate: string | null;
  amount: number;
  paid: number;
  balance: number;
  fileUrl: string | null;
  fileName: string | null;
  notes: string | null;
  payments: Payment[];
  batchId: string | null;
  batchNumber: number | null;
}

export interface Expense {
  id?: string;
  concept: string;
  quantity: number;
  unitCost: number;
  total?: number;
}

export type InvoiceStatus = 'Paid' | 'Overdue' | 'Partial' | 'Pending';

export interface InvoiceListItem {
  id: string;
  number: string;
  date: string;
  dueDate: string | null;
  amount: number;
  paid: number;
  balance: number;
  status: InvoiceStatus;
  quoteId: string;
  quoteCode: string;
  clientId: string;
  clientName: string;
  lastPaymentAt: string | null;
  fileUrl: string | null;
  batchNumber: number | null;
}

export interface PaymentsOverview {
  receivable: number;
  overdue: number;
  overdueCount: number;
  collectedThisMonth: number;
  invoices: InvoiceListItem[];
}

export interface CreatePayment {
  date: string;
  amount: number;
  method: PaymentMethod;
  reference: string | null;
  notes: string | null;
}

export interface QuoteDetail {
  id: string;
  number: number;
  code: string;
  client: ClientRef;
  contact: Contact | null;
  owner: UserRef | null;
  status: QuoteStatus;
  issueDate: string;
  validUntil: string | null;
  title: string | null;
  notes: string | null;
  terms: string | null;
  subtotal: number;
  taxRate: number;
  tax: number;
  total: number;
  expectedWheels: number;
  wheelsDone: number;
  tiresWithKimco: number;
  sentAt: string | null;
  approvedAt: string | null;
  completedAt: string | null;
  invoices: Invoice[];
  lines: QuoteLine[];
  activities: Activity[];
  followUps: FollowUp[];
  appointments: Appointment[];
  stage: JobStage | null;
  statusReason: string | null;
  acceptance: Acceptance | null;
  tiresReceived: number;
  tiresDelivered: number;
  workClose: WorkClose | null;
  expenses: Expense[];
  batches: WorkBatch[];
}

export interface SaveQuote {
  clientId: string;
  contactId: string | null;
  ownerId: string | null;
  title: string | null;
  issueDate: string | null;
  validUntil: string | null;
  notes: string | null;
  terms: string | null;
  lines: QuoteLine[];
}

export interface Photo {
  id: string;
  url: string;
  fileName: string;
  createdAt: string;
}

export interface WheelRecord {
  id: string;
  quoteId: string;
  vehicleId: string | null;
  plate: string | null;
  position: string | null;
  tireBrand: string | null;
  tireSize: string | null;
  serial: string | null;
  productId: string | null;
  productName: string | null;
  productQuantity: number | null;
  notes: string | null;
  workedAt: string;
  workedBy: UserRef;
  photos: Photo[];
  /** The partial delivery (avance) that closed this wheel. */
  batchId: string | null;
}

export interface SaveWheel {
  vehicleId: string | null;
  plate: string | null;
  position: string | null;
  tireBrand: string | null;
  tireSize: string | null;
  serial: string | null;
  productId: string | null;
  productQuantity: number | null;
  notes: string | null;
  workedAt: string | null;
}

export interface Movement {
  id: string;
  quoteId: string;
  type: MovementType;
  occurredAt: string;
  tireCount: number;
  location: string | null;
  counterpartName: string | null;
  counterpartId: string | null;
  notes: string | null;
  registeredBy: UserRef;
  appointmentId: string | null;
  photos: Photo[];
}

export interface CreateMovement {
  type: MovementType;
  occurredAt: string | null;
  tireCount: number;
  location: string | null;
  counterpartName: string | null;
  counterpartId: string | null;
  notes: string | null;
  appointmentId: string | null;
}

export interface JobWork {
  quoteId: string;
  code: string;
  status: QuoteStatus;
  client: ClientRef;
  title: string | null;
  expectedWheels: number;
  wheelsDone: number;
  tiresWithKimco: number;
  stage: JobStage | null;
  fulfillment: FulfillmentMode | null;
  wheels: WheelRecord[];
  movements: Movement[];
  vehicles: Vehicle[];
  products: Product[];
  appointments: Appointment[];
  /** Quote lines with quantities only (no prices): what the workshop confirms when closing. */
  lines: WorkLine[];
  workClose: { doneAt: string; doneBy: UserRef | null; notes: string | null; materials: QuoteMaterial[] } | null;
  materialNames: string[];
  batches: FieldBatch[];
}

/** A partial delivery (avance): what was finished in one batch, at the OC's prices. */
export interface WorkBatch {
  id: string;
  number: number;
  doneAt: string;
  doneBy: UserRef | null;
  notes: string | null;
  subtotal: number;
  tax: number;
  total: number;
  /** Tires in this batch (what may be handed back). */
  wheels: number;
  /** Wheel records closed with this batch. */
  wheelRecords: number;
  lines: { quoteLineId: string; description: string; quantity: number; lineTotal: number }[];
  materials: QuoteMaterial[];
  invoiceId: string | null;
  invoiceNumber: string | null;
}

/** A partial delivery as the field app sees it (quantities only). */
export interface FieldBatch {
  id: string;
  number: number;
  doneAt: string;
  wheels: number;
  notes: string | null;
  lines: { quoteLineId: string; quantity: number }[];
  materials: QuoteMaterial[];
  invoiced: boolean;
}

export interface WorkLine {
  id: string;
  description: string;
  quantity: number;
  unit: ProductUnit;
  wheels: number;
  finalQuantity: number | null;
}

export interface Appointment {
  id: string;
  type: AppointmentType;
  status: AppointmentStatus;
  clientId: string;
  clientName: string;
  quoteId: string | null;
  quoteCode: string | null;
  scheduledAt: string;
  durationMinutes: number;
  address: string | null;
  contactName: string | null;
  contactPhone: string | null;
  expectedTires: number | null;
  notes: string | null;
  assignedTo: UserRef | null;
  doneAt: string | null;
}

export interface SaveAppointment {
  type: AppointmentType;
  clientId: string;
  quoteId: string | null;
  scheduledAt: string;
  durationMinutes: number;
  address: string | null;
  contactName: string | null;
  contactPhone: string | null;
  expectedTires: number | null;
  notes: string | null;
  assignedToId: string | null;
}

export interface FieldJob {
  id: string;
  number: number;
  code: string;
  clientName: string;
  title: string | null;
  status: QuoteStatus;
  stage: JobStage | null;
  fulfillment: FulfillmentMode | null;
  workDone: boolean;
  tiresReceived: boolean;
  expectedWheels: number;
  wheelsDone: number;
  tiresWithKimco: number;
  movements: number;
  nextAppointmentAt: string | null;
}

export interface FieldHome {
  appointments: Appointment[];
  activeJobs: FieldJob[];
}

export interface ClientReportRow {
  clientId: string;
  clientName: string;
  taxId: string | null;
  quotes: number;
  approvedQuotes: number;
  approvedAmount: number;
  invoicedAmount: number;
  wheelsDone: number;
  vehicles: number;
  lastWorkAt: string | null;
}

export interface ClientWork {
  clientId: string;
  wheelsDone: number;
  quotes: number;
  approvedAmount: number;
  invoicedAmount: number;
  lastWorkAt: string | null;
  quoteList: QuoteListItem[];
  vehicles: Vehicle[];
  recentWheels: WheelRecord[];
}
