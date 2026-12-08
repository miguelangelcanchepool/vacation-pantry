/**
 * Tipos del dominio administrativo. Reflejan las tablas de la arquitectura V2
 * (columnas en camelCase). Son el contrato entre la interfaz y la capa de
 * servicios: al conectar Supabase cambia la implementación, no estos tipos.
 *
 * Campos marcados DEMO no existen (todavía) en V2: son provisionales y no
 * representan una decisión de arquitectura.
 */
import type { AdminRole } from "@/lib/admin/permissions";
import type { OrderStatus, PaymentStatus } from "@/lib/admin/statuses";
import type {
  ActorSource,
  DiscountType,
  OrderItemStatus,
  ResponseChannel,
  SubstitutionStatus,
  TaxTreatment,
} from "@/lib/business-rules";

export type Localized = { es: string; en: string };

export type AdminUser = {
  id: string;
  fullName: string;
  email: string;
  role: AdminRole;
  isActive: boolean;
  lastSeenAt: string | null;
  createdAt: string;
};

export type Category = {
  id: string;
  parentId: string | null;
  slug: string;
  name: Localized;
  description: Localized | null;
  /** Ruta en Storage; sin fotografía todavía. */
  imagePath: string | null;
  sortOrder: number;
  isActive: boolean;
};

export type ProductAvailability = "available" | "unavailable" | "discontinued";

export type Product = {
  id: string;
  slug: string;
  sku: string | null;
  categoryId: string;
  taxProfileId: string;
  name: Localized;
  description: Localized | null;
  brand: string | null;
  unitLabel: Localized;
  priceCents: number;
  compareAtPriceCents: number | null;
  availability: ProductAvailability;
  maxPerOrder: number | null;
  isActive: boolean;
  sortOrder: number;
  /** Fotografía pendiente de Storage. */
  imagePath: string | null;
  updatedAt: string;
};

export type TaxProfile = {
  id: string;
  code: string;
  nameEs: string;
  /** `null` = pendiente de validación contable (en V2 es obligatorio). */
  ivaTreatment: TaxTreatment | null;
  ivaRate: number | null;
  iepsRate: number | null;
  iepsFixedCentsPerUnit: number | null;
  satProductCode: string | null;
  notes: string | null;
  isActive: boolean;
};

export type StoreSettings = {
  /** Pendiente de esquema: V2 no tiene este campo. */
  businessName: null;
  timezone: string;
  baseCurrency: "MXN";
  minLeadHours: number;
  /** `null` = tarifa aún no definida (en V2 es obligatoria). */
  deliveryFeeCents: number | null;
  deliveryFeeTaxProfileId: string | null;
  pricesIncludeTax: boolean;
  unpaidOrderExpiryHours: number;
  substitutionResponseHours: number;
  transferWhatsappNumber: string | null;
  bankTransferInstructions: Localized;
  orderNumberPrefix: string;
  updatedBy: string | null;
  updatedAt: string;
};

export type ExchangeRate = {
  id: string;
  baseCurrency: "MXN";
  quoteCurrency: "USD";
  mxnPerUnit: number;
  effectiveFrom: string;
  source: string;
  setBy: string | null;
  createdAt: string;
};

export type DeliverySlot = {
  id: string;
  code: "morning" | "midday" | "afternoon";
  label: Localized;
  startTime: string;
  endTime: string;
  isActive: boolean;
};

export type PartnerVilla = {
  id: string;
  slug: string;
  name: string;
  location: Localized;
  description: Localized | null;
  websiteUrl: string | null;
  imagePath: string | null;
  imageAlt: Localized;
  isPublished: boolean;
  sortOrder: number;
  updatedAt: string;
};

/** Zonas de servicio. DEMO: V2 no define zonas, tarifas ni condiciones por zona. */
export type Zone = "cancun" | "isla_mujeres";

/**
 * DEMO — Directorio operativo. Sin tabla ni relaciones definitivas: los
 * pedidos guardan su propia copia de la propiedad (`propertyName`,
 * `deliveryAddress`) y aquí solo se relacionan por nombre para consultar.
 */
export type DirectoryEntry = {
  id: string;
  name: string;
  zone: Zone;
  address: string;
  accessNotes: string | null;
  contactName: string | null;
  contactPhone: string | null;
  receptionHours: string | null;
  notes: string | null;
  isActive: boolean;
  updatedAt: string;
};

export type Customer = {
  id: string;
  email: string;
  fullName: string;
  phone: string;
  preferredLocale: "es" | "en";
  marketingOptIn: boolean;
  createdAt: string;
};

export type OrderItem = {
  id: string;
  orderId: string;
  lineNumber: number;
  productId: string | null;
  productName: Localized;
  unitLabel: Localized;
  sku: string | null;
  categoryNameEs: string;
  quantity: number;
  unitPriceCents: number;
  lineSubtotalCents: number;
  lineDiscountCents: number;
  lineTotalCents: number;
  taxProfileCode: string;
  status: OrderItemStatus;
  substitutesItemId: string | null;
};

export type Order = {
  id: string;
  orderNumber: string;
  source: "online" | "admin";
  createdBy: string | null;
  customerId: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  locale: "es" | "en";
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  propertyName: string;
  deliveryAddress: string;
  arrivalDate: string;
  arrivalTime: string | null;
  departureDate: string;
  guests: number;
  deliveryInstructions: string | null;
  deliveryDate: string;
  deliverySlotId: string;
  deliverySlotLabel: Localized;
  deliveryWindowStart: string;
  deliveryWindowEnd: string;
  itemsSubtotalCents: number;
  discountCents: number;
  deliveryFeeCents: number | null;
  totalCents: number;
  couponId: string | null;
  couponCodeSnapshot: string | null;
  displayCurrency: "MXN" | "USD";
  exchangeRateSnapshot: number | null;
  placedAt: string;
  paymentDueAt: string | null;
  paidAt: string | null;
  deliveredAt: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  internalNotes: string | null;
};

export type OrderStatusChange = {
  id: string;
  orderId: string;
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  changedBy: string | null;
  source: ActorSource;
  reason: string | null;
  createdAt: string;
};

/**
 * DEMO — Responsable de la entrega. V2 solo prevé `assigned_to` → admin_users;
 * el repartidor externo (nombre libre) es provisional y no define la base.
 */
export type DeliveryAssignee = { kind: "admin"; userId: string } | { kind: "external"; name: string };

export type Delivery = {
  orderId: string;
  assignee: DeliveryAssignee | null;
  dispatchedAt: string | null;
  deliveredAt: string | null;
  receivedByName: string | null;
  deliveryProofReference: string | null;
  notes: string | null;
};

export type SubstitutionRequest = {
  id: string;
  orderId: string;
  orderItemId: string;
  proposedProductId: string | null;
  proposedName: Localized | null;
  proposedQuantity: number | null;
  proposedUnitPriceCents: number | null;
  priceDifferenceCents: number;
  status: SubstitutionStatus;
  requestedBy: string;
  requestedAt: string;
  expiresAt: string;
  respondedAt: string | null;
  responseChannel: ResponseChannel | null;
  responseRecordedBy: string | null;
  responseEvidence: string | null;
};

export type PaymentProviderCode = "mercadopago" | "bank_transfer";

export type Payment = {
  id: string;
  orderId: string;
  providerCode: PaymentProviderCode;
  method: "checkout_pro" | "bank_transfer";
  status: PaymentStatus;
  amountCents: number;
  currency: "MXN";
  capturedAmountCents: number | null;
  refundedAmountCents: number;
  providerPaymentId: string | null;
  transferReference: string | null;
  proofChannel: "whatsapp" | "email";
  verifiedBy: string | null;
  verifiedAt: string | null;
  approvedAt: string | null;
  createdAt: string;
};

export type PaymentStatusChange = {
  id: string;
  paymentId: string;
  fromStatus: PaymentStatus | null;
  toStatus: PaymentStatus;
  source: "webhook" | "admin" | "system" | "reconciliation";
  changedBy: string | null;
  createdAt: string;
};

export type RefundStatus = "pending" | "processing" | "succeeded" | "failed";

export type Refund = {
  id: string;
  paymentId: string;
  orderId: string;
  amountCents: number;
  reason: string;
  substitutionRequestId: string | null;
  status: RefundStatus;
  requestedBy: string;
  processedAt: string | null;
  createdAt: string;
};

export type Coupon = {
  id: string;
  code: string;
  description: string | null;
  discountType: DiscountType;
  percentOff: number | null;
  amountOffCents: number | null;
  maxDiscountCents: number | null;
  minItemsSubtotalCents: number;
  startsAt: string | null;
  endsAt: string | null;
  maxRedemptions: number | null;
  maxRedemptionsPerEmail: number | null;
  appliesTo: "order";
  isActive: boolean;
  createdBy: string | null;
  createdAt: string;
};

export type CouponRedemption = {
  id: string;
  couponId: string;
  orderId: string;
  customerEmail: string;
  discountCents: number;
  status: "reserved" | "confirmed" | "released";
};

export type AuditAction = "insert" | "update" | "delete" | "soft_delete" | "status_change" | "login" | "export";

export type AuditEntry = {
  id: string;
  occurredAt: string;
  actorUserId: string | null;
  actorSource: ActorSource;
  action: AuditAction;
  tableName: string;
  recordId: string;
  /** DEMO: etiqueta legible del registro (número de pedido, código…). */
  recordLabel: string;
  oldData: Record<string, unknown> | null;
  newData: Record<string, unknown> | null;
  /** Generada en esta sesión: no se guardó en ningún lado. */
  temporary: boolean;
};

/** Todo el estado de la demostración. */
export type DemoDatabase = {
  users: AdminUser[];
  categories: Category[];
  products: Product[];
  taxProfiles: TaxProfile[];
  settings: StoreSettings;
  exchangeRates: ExchangeRate[];
  deliverySlots: DeliverySlot[];
  villas: PartnerVilla[];
  directory: DirectoryEntry[];
  customers: Customer[];
  orders: Order[];
  orderItems: OrderItem[];
  orderHistory: OrderStatusChange[];
  deliveries: Delivery[];
  substitutions: SubstitutionRequest[];
  payments: Payment[];
  paymentHistory: PaymentStatusChange[];
  refunds: Refund[];
  coupons: Coupon[];
  couponRedemptions: CouponRedemption[];
  audit: AuditEntry[];
};

/** Respuesta de una operación de escritura. */
export type ServiceResult<T = void> =
  | { ok: true; data: T }
  | { ok: false; code: import("@/lib/business-rules").RuleCode; params?: Record<string, string | number> };
