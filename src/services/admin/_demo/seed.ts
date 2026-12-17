/**
 * DATOS DE DEMOSTRACIÓN del portal administrativo.
 *
 * Todo es FICTICIO: clientes, propiedades, pedidos, pagos y referencias. Los
 * productos y precios son los mismos de la tienda de demostración
 * (`src/lib/catalog/demo-data.ts`) y las villas son las de la página de inicio,
 * para que ambas partes cuenten la misma historia.
 *
 * Los importes, vencimientos y resultados se calculan con las reglas de
 * negocio centralizadas (`@/lib/business-rules`), no a mano, para que sean
 * coherentes entre módulos.
 *
 * No se inventan valores fiscales ni tarifas: la tarifa de entrega y las
 * tasas de impuestos quedan "pendientes de definir".
 */
import { partnerVillas } from "@/content/partner-villas";
import type { OrderStatus, PaymentStatus } from "@/lib/admin/statuses";
import {
  cancunInstant,
  couponDiscount,
  computeOrderTotals,
  deliveryWindow,
  distributeDiscount,
  paymentDueAt,
  paymentStatusAfterRefund,
  priceDifferenceCents,
  resolveSubstitution,
  substitutionExpiresAt,
  summarizeOrderPaymentStatus,
  type ActorSource,
  type OrderItemStatus,
  type ResponseChannel,
  type SubstitutionStatus,
} from "@/lib/business-rules";
import { demoCategories, demoProducts } from "@/lib/catalog/demo-data";
import type {
  AuditEntry,
  Category,
  Coupon,
  CouponRedemption,
  Customer,
  DemoDatabase,
  DeliveryAssignee,
  DeliverySlot,
  DirectoryEntry,
  Order,
  OrderItem,
  Payment,
  PricedProduct,
  SubstitutionRequest,
} from "../types";

/**
 * Reloj fijo de la demostración: 7 de diciembre de 2026, 10:00 en Cancún.
 * Así los vencimientos (2 h) y la anticipación (24 h) se ven siempre igual.
 */
export const DEMO_NOW = cancunInstant("2026-12-07", "10:00");

const at = (date: string, time: string) => cancunInstant(date, time);

// ── Administradores ─────────────────────────────────────────────────────────
export const DEMO_USER_IDS = {
  owner: "usr-owner",
  admin: "usr-admin",
  admin2: "usr-admin2",
  admin3: "usr-admin3",
} as const;

/** Usuario simulado con el que se entra según el rol elegido en la barra superior. */
export const DEMO_ACTOR_BY_ROLE = { owner: DEMO_USER_IDS.owner, admin: DEMO_USER_IDS.admin } as const;

const users: DemoDatabase["users"] = [
  { id: DEMO_USER_IDS.owner, fullName: "Fundador (demo)", email: "owner@example.com", role: "owner", isActive: true, lastSeenAt: at("2026-12-07", "09:40"), createdAt: at("2026-11-01", "09:00") },
  { id: DEMO_USER_IDS.admin, fullName: "Ana · Operaciones (demo)", email: "ana.operaciones@example.com", role: "admin", isActive: true, lastSeenAt: at("2026-12-07", "09:55"), createdAt: at("2026-11-03", "10:00") },
  { id: DEMO_USER_IDS.admin2, fullName: "Luis · Compras y entregas (demo)", email: "luis.entregas@example.com", role: "admin", isActive: true, lastSeenAt: at("2026-12-07", "09:20"), createdAt: at("2026-11-03", "10:05") },
  { id: DEMO_USER_IDS.admin3, fullName: "Marta · Soporte (demo)", email: "marta.soporte@example.com", role: "admin", isActive: false, lastSeenAt: at("2026-11-20", "18:00"), createdAt: at("2026-11-05", "12:00") },
];

// ── Catálogo ────────────────────────────────────────────────────────────────
const TAX_PENDING = "tax-pending";

const parentCategories: Category[] = demoCategories.map((category, index) => ({
  id: `cat-${category.id}`,
  parentId: null,
  slug: category.id,
  name: category.name,
  description: category.description,
  imagePath: null,
  sortOrder: index,
  isActive: true,
}));

/** Subcategorías de ejemplo (V2 permite dos niveles). */
const subcategories: Category[] = [
  { id: "cat-produce-fruit", parentId: "cat-produce", slug: "frutas-tropicales", name: { es: "Frutas tropicales", en: "Tropical fruit" }, description: null, imagePath: null, sortOrder: 0, isActive: true },
  { id: "cat-produce-veg", parentId: "cat-produce", slug: "verduras", name: { es: "Verduras y hojas", en: "Vegetables & greens" }, description: null, imagePath: null, sortOrder: 1, isActive: true },
  { id: "cat-beverages-water", parentId: "cat-beverages", slug: "aguas", name: { es: "Aguas", en: "Water" }, description: null, imagePath: null, sortOrder: 0, isActive: true },
  { id: "cat-beverages-juice", parentId: "cat-beverages", slug: "jugos", name: { es: "Jugos y bebidas naturales", en: "Juices & natural drinks" }, description: null, imagePath: null, sortOrder: 1, isActive: true },
];

const SUBCATEGORY_BY_PRODUCT: Record<string, string> = {
  "mango-ataulfo": "cat-produce-fruit",
  "pina-miel": "cat-produce-fruit",
  "papaya-maradol": "cat-produce-fruit",
  platano: "cat-produce-fruit",
  "aguacate-hass": "cat-produce-veg",
  limon: "cat-produce-veg",
  jitomate: "cat-produce-veg",
  "mezcla-lechugas": "cat-produce-veg",
  "agua-natural": "cat-beverages-water",
  "agua-mineral": "cat-beverages-water",
  "jugo-naranja": "cat-beverages-juice",
  "agua-coco": "cat-beverages-juice",
};

/** Productos sin existencia en la demostración (interruptor operativo). */
const UNAVAILABLE = new Set(["jamon-serrano", "guantes-limpieza"]);

const products: PricedProduct[] = demoProducts.map((product, index) => ({
  id: `prd-${product.slug}`,
  slug: product.slug,
  sku: null,
  categoryId: SUBCATEGORY_BY_PRODUCT[product.slug] ?? `cat-${product.categoryId}`,
  taxProfileId: TAX_PENDING,
  name: product.name,
  description: product.description,
  brand: null,
  unitLabel: product.unit,
  priceCents: product.priceCents,
  compareAtPriceCents: null,
  availability: UNAVAILABLE.has(product.slug) ? "unavailable" : "available",
  maxPerOrder: null,
  isActive: true,
  sortOrder: index,
  updatedAt: at("2026-12-01", "09:00"),
  publicationStatus: "published",
  submittedAt: null,
  publishedAt: at("2026-12-01", "09:00"),
}));

const productBySlug = (slug: string): PricedProduct => {
  const product = products.find((item) => item.slug === slug);
  if (!product) throw new Error(`Producto de demostración inexistente: ${slug}`);
  return product;
};

const categoryNameEs = (categoryId: string): string => {
  const all = [...parentCategories, ...subcategories];
  const category = all.find((item) => item.id === categoryId);
  const parent = category?.parentId ? all.find((item) => item.id === category.parentId) : category;
  return parent?.name.es ?? "";
};

// ── Configuración ───────────────────────────────────────────────────────────
const taxProfiles: DemoDatabase["taxProfiles"] = [
  {
    id: TAX_PENDING,
    code: "PENDIENTE",
    nameEs: "Pendiente de validación contable",
    ivaTreatment: null,
    ivaRate: null,
    iepsRate: null,
    iepsQuotaCents: null,
    iepsQuotaMeasure: null,
    validFrom: null,
    nextChangeOn: null,
    satProductCode: null,
    satTaxObject: null,
    isDefault: false,
    validatedAt: null,
    validationNotes: null,
    notes: "Perfil provisional de la demostración. Las tasas, el tratamiento de IVA/IEPS y las claves SAT las define el contador.",
    isActive: true,
  },
];

const settings: DemoDatabase["settings"] = {
  businessName: null,
  timezone: "America/Cancun",
  baseCurrency: "MXN",
  minLeadHours: 24,
  deliveryFeeCents: null,
  deliveryFeeTaxProfileId: null,
  deliverySatProductCode: null,
  deliverySatUnitCode: null,
  pricesIncludeTax: true,
  unpaidOrderExpiryHours: 2,
  substitutionResponseHours: 2,
  transferWhatsappNumber: null,
  bankTransferInstructions: { es: "", en: "" },
  orderNumberPrefix: "VP-",
  updatedBy: DEMO_USER_IDS.owner,
  updatedAt: at("2026-12-01", "09:00"),
};

/** Tipos de cambio FICTICIOS (solo para mostrar el historial). */
const exchangeRates: DemoDatabase["exchangeRates"] = [
  { id: "fx-1", baseCurrency: "MXN", quoteCurrency: "USD", mxnPerUnit: 17.8, effectiveFrom: at("2026-11-01", "08:00"), source: "manual", setBy: DEMO_USER_IDS.owner, createdAt: at("2026-11-01", "08:00") },
  { id: "fx-2", baseCurrency: "MXN", quoteCurrency: "USD", mxnPerUnit: 18.05, effectiveFrom: at("2026-11-20", "08:00"), source: "manual", setBy: DEMO_USER_IDS.owner, createdAt: at("2026-11-20", "08:00") },
  { id: "fx-3", baseCurrency: "MXN", quoteCurrency: "USD", mxnPerUnit: 17.95, effectiveFrom: at("2026-12-01", "08:00"), source: "manual", setBy: DEMO_USER_IDS.owner, createdAt: at("2026-12-01", "08:00") },
];

/**
 * Horarios de DEMOSTRACIÓN (los mismos nombres que el checkout de la tienda).
 * Las horas son provisionales: los horarios reales aún no están definidos.
 */
const deliverySlots: DeliverySlot[] = [
  { id: "slot-morning", code: "morning", label: { es: "Mañana", en: "Morning" }, startTime: "09:00", endTime: "12:00", isActive: true },
  { id: "slot-midday", code: "midday", label: { es: "Mediodía", en: "Midday" }, startTime: "12:00", endTime: "15:00", isActive: true },
  { id: "slot-afternoon", code: "afternoon", label: { es: "Tarde", en: "Afternoon" }, startTime: "15:00", endTime: "18:00", isActive: true },
];

const villas: DemoDatabase["villas"] = partnerVillas.map((villa, index) => ({
  id: villa.id,
  slug: villa.id,
  name: villa.name,
  location: villa.location,
  description: null,
  websiteUrl: villa.url ?? null,
  imagePath: null,
  imageAlt: villa.imageAlt,
  isPublished: true,
  sortOrder: index,
  updatedAt: at("2026-12-01", "09:00"),
}));

// ── Directorio operativo (DEMO, sin tabla definitiva) ───────────────────────
const directory: DirectoryEntry[] = [
  { id: "dir-coral", name: "Residencial Coral", zone: "cancun", address: "Blvd. de ejemplo km 0, Zona Hotelera, Cancún", accessNotes: "Caseta de vigilancia: anunciar la entrega a nombre del huésped.", contactName: "Recepción (ejemplo)", contactPhone: "+52 998 000 0101", receptionHours: "08:00–20:00", notes: null, isActive: true, updatedAt: at("2026-11-25", "10:00") },
  { id: "dir-marea", name: "Condominio Marea", zone: "cancun", address: "Av. de ejemplo 123, Puerto Cancún", accessNotes: "Acceso por el estacionamiento de visitas.", contactName: "Administración (ejemplo)", contactPhone: "+52 998 000 0102", receptionHours: "09:00–18:00", notes: null, isActive: true, updatedAt: at("2026-11-25", "10:00") },
  { id: "dir-horizonte", name: "Torre Horizonte", zone: "cancun", address: "Calle de ejemplo 45, Zona Hotelera, Cancún", accessNotes: "Dejar en conserjería si el huésped no está.", contactName: "Conserjería (ejemplo)", contactPhone: "+52 998 000 0103", receptionHours: "24 h", notes: null, isActive: true, updatedAt: at("2026-11-25", "10:00") },
  { id: "dir-tortuga", name: "Casa Tortuga", zone: "isla_mujeres", address: "Calle de ejemplo 7, Centro, Isla Mujeres", accessNotes: "Coordinar la llegada con el anfitrión.", contactName: "Anfitrión (ejemplo)", contactPhone: "+52 998 000 0201", receptionHours: null, notes: null, isActive: true, updatedAt: at("2026-11-25", "10:00") },
  { id: "dir-gaviota", name: "Casa Gaviota", zone: "isla_mujeres", address: "Camino de ejemplo s/n, Sac Bajo, Isla Mujeres", accessNotes: "Portón azul; tocar el timbre.", contactName: "Anfitriona (ejemplo)", contactPhone: "+52 998 000 0202", receptionHours: null, notes: null, isActive: true, updatedAt: at("2026-11-25", "10:00") },
  { id: "dir-manglar", name: "Casa Manglar", zone: "isla_mujeres", address: "Calle de ejemplo 22, Laguna, Isla Mujeres", accessNotes: null, contactName: "Administrador (ejemplo)", contactPhone: "+52 998 000 0203", receptionHours: "10:00–19:00", notes: null, isActive: true, updatedAt: at("2026-11-25", "10:00") },
  { id: "dir-antigua", name: "Villa Antigua", zone: "cancun", address: "Calle de ejemplo 9, Cancún", accessNotes: null, contactName: null, contactPhone: null, receptionHours: null, notes: "Registro inactivo de ejemplo.", isActive: false, updatedAt: at("2026-11-25", "10:00") },
];

// ── Clientes (ficticios, correos @example.com) ──────────────────────────────
const customerList: Array<Omit<Customer, "createdAt">> = [
  { id: "cus-laura", email: "laura.mendez@example.com", fullName: "Laura Méndez", phone: "+52 55 0000 0001", preferredLocale: "es", marketingOptIn: true },
  { id: "cus-michael", email: "michael.turner@example.com", fullName: "Michael Turner", phone: "+1 555 010 0001", preferredLocale: "en", marketingOptIn: false },
  { id: "cus-sofia", email: "sofia.ramirez@example.com", fullName: "Sofía Ramírez", phone: "+52 55 0000 0002", preferredLocale: "es", marketingOptIn: false },
  { id: "cus-jennifer", email: "jennifer.brooks@example.com", fullName: "Jennifer Brooks", phone: "+1 555 010 0002", preferredLocale: "en", marketingOptIn: true },
  { id: "cus-carlos", email: "carlos.ortega@example.com", fullName: "Carlos Ortega", phone: "+52 81 0000 0003", preferredLocale: "es", marketingOptIn: false },
  { id: "cus-emily", email: "emily.walsh@example.com", fullName: "Emily Walsh", phone: "+1 555 010 0003", preferredLocale: "en", marketingOptIn: false },
  { id: "cus-andrea", email: "andrea.castillo@example.com", fullName: "Andrea Castillo", phone: "+52 33 0000 0004", preferredLocale: "es", marketingOptIn: true },
  { id: "cus-david", email: "david.kim@example.com", fullName: "David Kim", phone: "+1 555 010 0004", preferredLocale: "en", marketingOptIn: false },
];

// ── Cupones (de demostración) ───────────────────────────────────────────────
const coupons: Coupon[] = [
  { id: "cpn-bienvenida", code: "BIENVENIDA10", description: "Cupón de demostración: primera compra.", discountType: "percentage", percentOff: 10, amountOffCents: null, maxDiscountCents: null, minItemsSubtotalCents: 50000, startsAt: at("2026-11-01", "00:00"), endsAt: at("2027-01-31", "23:59"), maxRedemptions: 100, maxRedemptionsPerEmail: 1, appliesTo: "order", isActive: true, createdBy: DEMO_USER_IDS.owner, createdAt: at("2026-10-28", "12:00") },
  { id: "cpn-isla", code: "ISLA150", description: "Cupón de demostración: importe fijo.", discountType: "fixed_amount", percentOff: null, amountOffCents: 15000, maxDiscountCents: null, minItemsSubtotalCents: 120000, startsAt: at("2026-12-01", "00:00"), endsAt: at("2026-12-31", "23:59"), maxRedemptions: 50, maxRedemptionsPerEmail: 1, appliesTo: "order", isActive: true, createdBy: DEMO_USER_IDS.owner, createdAt: at("2026-11-28", "12:00") },
  { id: "cpn-navidad", code: "NAVIDAD15", description: "Cupón de demostración: programado.", discountType: "percentage", percentOff: 15, amountOffCents: null, maxDiscountCents: 30000, minItemsSubtotalCents: 100000, startsAt: at("2026-12-20", "00:00"), endsAt: at("2026-12-26", "23:59"), maxRedemptions: 30, maxRedemptionsPerEmail: 1, appliesTo: "order", isActive: true, createdBy: DEMO_USER_IDS.admin, createdAt: at("2026-12-02", "12:00") },
  { id: "cpn-verano", code: "VERANO2026", description: "Cupón de demostración: vencido.", discountType: "fixed_amount", percentOff: null, amountOffCents: 10000, maxDiscountCents: null, minItemsSubtotalCents: 80000, startsAt: at("2026-06-01", "00:00"), endsAt: at("2026-08-31", "23:59"), maxRedemptions: null, maxRedemptionsPerEmail: 1, appliesTo: "order", isActive: false, createdBy: DEMO_USER_IDS.owner, createdAt: at("2026-05-25", "12:00") },
];

// ── Pedidos ─────────────────────────────────────────────────────────────────
type When = [date: string, time: string];
type Actor = string | "system" | "webhook";

type OrderSpec = {
  n: number;
  customerId: string;
  propertyId: string;
  locale: "es" | "en";
  placed: When;
  arrival: string;
  departure: string;
  guests: number;
  delivery: [date: string, slot: DeliverySlot["code"]];
  items: Array<[slug: string, quantity: number, status?: OrderItemStatus]>;
  couponId?: string;
  instructions?: string;
  internalNotes?: string;
  /** Historial de estados; el último es el estado actual. */
  timeline: Array<[status: OrderStatus, when: When, actor: Actor, reason?: string]>;
  payment: {
    provider: "mercadopago" | "bank_transfer";
    status: PaymentStatus;
    created: When;
    approved?: When;
    verifiedBy?: string;
    reference?: string;
  };
  substitution?: {
    itemSlug: string;
    proposed: [slug: string, quantity: number] | null;
    status: SubstitutionStatus;
    requested: When;
    requestedBy: string;
    responded?: When;
    channel?: ResponseChannel;
    recordedBy?: string;
    evidence?: string;
  };
  /** Reembolso total al cancelar un pedido pagado. */
  cancelRefund?: { when: When; by: string; reason: string };
  delivery_?: { assignee?: DeliveryAssignee; dispatched?: When; delivered?: When; receivedBy?: string; notes?: string };
};

const ISLA_DRIVER: DeliveryAssignee = { kind: "external", name: "Chofer externo · Ruta Isla (demo)" };
const LUIS: DeliveryAssignee = { kind: "admin", userId: DEMO_USER_IDS.admin2 };
const { owner: OWNER, admin: ANA, admin2: LUIS_ID } = DEMO_USER_IDS;

const ORDER_SPECS: OrderSpec[] = [
  {
    n: 101, customerId: "cus-laura", propertyId: "dir-coral", locale: "es", placed: ["2026-11-30", "18:20"],
    arrival: "2026-12-03", departure: "2026-12-10", guests: 6, delivery: ["2026-12-03", "midday"],
    items: [["agua-natural", 2, "purchased"], ["aguacate-hass", 1, "purchased"], ["huevo", 1, "purchased"], ["cafe-molido", 1, "purchased"], ["tortillas-maiz", 1, "purchased"], ["limon", 1, "purchased"]],
    timeline: [["pending_payment", ["2026-11-30", "18:20"], "system"], ["payment_confirmed", ["2026-11-30", "18:24"], "webhook"], ["preparing", ["2026-12-02", "08:30"], ANA], ["ready_for_delivery", ["2026-12-03", "10:40"], LUIS_ID], ["out_for_delivery", ["2026-12-03", "11:50"], LUIS_ID], ["delivered", ["2026-12-03", "12:55"], LUIS_ID]],
    payment: { provider: "mercadopago", status: "approved", created: ["2026-11-30", "18:21"], approved: ["2026-11-30", "18:24"] },
    delivery_: { assignee: LUIS, dispatched: ["2026-12-03", "11:50"], delivered: ["2026-12-03", "12:55"], receivedBy: "Laura Méndez" },
  },
  {
    n: 102, customerId: "cus-michael", propertyId: "dir-tortuga", locale: "en", placed: ["2026-12-01", "20:00"],
    arrival: "2026-12-05", departure: "2026-12-12", guests: 4, delivery: ["2026-12-05", "morning"], couponId: "cpn-bienvenida",
    items: [["agua-natural", 1, "purchased"], ["aguacate-hass", 1, "purchased"], ["pina-miel", 1, "purchased"], ["protector-solar", 1, "purchased"], ["jugo-naranja", 2]],
    timeline: [["pending_payment", ["2026-12-01", "20:00"], "system"], ["payment_confirmed", ["2026-12-01", "20:06"], "webhook"], ["preparing", ["2026-12-04", "08:00"], ANA], ["awaiting_substitution_approval", ["2026-12-04", "08:40"], "system"], ["preparing", ["2026-12-04", "09:05"], "system"], ["ready_for_delivery", ["2026-12-04", "18:00"], ANA], ["out_for_delivery", ["2026-12-05", "09:10"], LUIS_ID], ["delivered", ["2026-12-05", "10:35"], LUIS_ID]],
    payment: { provider: "mercadopago", status: "approved", created: ["2026-12-01", "20:01"], approved: ["2026-12-01", "20:06"] },
    substitution: { itemSlug: "jugo-naranja", proposed: ["agua-coco", 2], status: "rejected", requested: ["2026-12-04", "08:40"], requestedBy: ANA, responded: ["2026-12-04", "09:05"], channel: "whatsapp", recordedBy: ANA, evidence: "El cliente prefiere no sustituir (mensaje de ejemplo)." },
    delivery_: { assignee: ISLA_DRIVER, dispatched: ["2026-12-05", "09:10"], delivered: ["2026-12-05", "10:35"], receivedBy: "Michael Turner" },
  },
  {
    n: 103, customerId: "cus-sofia", propertyId: "dir-gaviota", locale: "es", placed: ["2026-12-04", "16:00"],
    arrival: "2026-12-07", departure: "2026-12-14", guests: 8, delivery: ["2026-12-07", "morning"],
    items: [["agua-natural", 3, "purchased"], ["mango-ataulfo", 1, "purchased"], ["yogur-griego", 1, "purchased"], ["granola", 1], ["cafe-molido", 1, "purchased"], ["papel-higienico", 1, "purchased"]],
    timeline: [["pending_payment", ["2026-12-04", "16:00"], "system"], ["payment_confirmed", ["2026-12-04", "16:03"], "webhook"], ["preparing", ["2026-12-06", "15:00"], ANA], ["awaiting_substitution_approval", ["2026-12-06", "16:30"], "system"], ["preparing", ["2026-12-06", "17:20"], "system"], ["ready_for_delivery", ["2026-12-06", "19:00"], ANA], ["out_for_delivery", ["2026-12-07", "09:20"], LUIS_ID]],
    payment: { provider: "mercadopago", status: "approved", created: ["2026-12-04", "16:01"], approved: ["2026-12-04", "16:03"] },
    substitution: { itemSlug: "granola", proposed: ["mezcla-nueces", 1], status: "approved", requested: ["2026-12-06", "16:30"], requestedBy: ANA, responded: ["2026-12-06", "17:20"], channel: "link" },
    delivery_: { assignee: ISLA_DRIVER, dispatched: ["2026-12-07", "09:20"] },
  },
  {
    n: 104, customerId: "cus-jennifer", propertyId: "dir-horizonte", locale: "en", placed: ["2026-12-04", "11:00"],
    arrival: "2026-12-08", departure: "2026-12-15", guests: 5, delivery: ["2026-12-07", "afternoon"],
    instructions: "Leave with the concierge if we are not in yet.",
    items: [["pechuga-pollo", 1, "purchased"], ["carne-hamburguesa", 1, "purchased"], ["bolillos", 2, "purchased"], ["totopos", 2, "purchased"], ["agua-mineral", 1, "purchased"], ["limon", 1, "purchased"]],
    timeline: [["pending_payment", ["2026-12-04", "11:00"], "system"], ["payment_confirmed", ["2026-12-04", "12:40"], ANA], ["preparing", ["2026-12-06", "09:00"], ANA], ["ready_for_delivery", ["2026-12-06", "17:30"], ANA]],
    payment: { provider: "bank_transfer", status: "approved", created: ["2026-12-04", "11:00"], approved: ["2026-12-04", "12:40"], verifiedBy: ANA, reference: "DEMO-SPEI-0001" },
    delivery_: { assignee: LUIS },
  },
  {
    n: 105, customerId: "cus-carlos", propertyId: "dir-marea", locale: "es", placed: ["2026-12-05", "09:00"],
    arrival: "2026-12-08", departure: "2026-12-11", guests: 3, delivery: ["2026-12-08", "morning"],
    internalNotes: "El cliente pidió pan del día (nota de ejemplo).",
    items: [["huevo", 2, "purchased"], ["leche-entera", 2, "purchased"], ["platano", 1], ["hogaza-masa-madre", 1], ["queso-manchego", 1, "purchased"], ["lavatrastes", 1]],
    timeline: [["pending_payment", ["2026-12-05", "09:00"], "system"], ["payment_confirmed", ["2026-12-05", "09:02"], "webhook"], ["preparing", ["2026-12-07", "08:15"], ANA]],
    payment: { provider: "mercadopago", status: "approved", created: ["2026-12-05", "09:01"], approved: ["2026-12-05", "09:02"] },
  },
  {
    n: 106, customerId: "cus-emily", propertyId: "dir-manglar", locale: "en", placed: ["2026-12-05", "14:00"],
    arrival: "2026-12-08", departure: "2026-12-13", guests: 4, delivery: ["2026-12-08", "midday"],
    items: [["croissants", 1], ["mantequilla", 1, "purchased"], ["jugo-naranja", 1, "purchased"], ["papaya-maradol", 1], ["agua-coco", 2, "purchased"]],
    timeline: [["pending_payment", ["2026-12-05", "14:00"], "system"], ["payment_confirmed", ["2026-12-05", "14:05"], "webhook"], ["preparing", ["2026-12-07", "08:30"], ANA], ["awaiting_substitution_approval", ["2026-12-07", "09:15"], "system"]],
    payment: { provider: "mercadopago", status: "approved", created: ["2026-12-05", "14:01"], approved: ["2026-12-05", "14:05"] },
    substitution: { itemSlug: "croissants", proposed: ["bolillos", 2], status: "pending", requested: ["2026-12-07", "09:15"], requestedBy: ANA },
  },
  {
    n: 107, customerId: "cus-andrea", propertyId: "dir-coral", locale: "es", placed: ["2026-12-05", "17:30"],
    arrival: "2026-12-09", departure: "2026-12-16", guests: 6, delivery: ["2026-12-08", "afternoon"],
    items: [["rib-eye", 1], ["salchichas", 1, "purchased"], ["tortillas-harina", 1, "purchased"], ["aceite-oliva", 1, "purchased"], ["mezcla-lechugas", 1, "purchased"], ["jitomate", 1, "purchased"]],
    timeline: [["pending_payment", ["2026-12-05", "17:30"], "system"], ["payment_confirmed", ["2026-12-05", "18:45"], OWNER], ["preparing", ["2026-12-07", "07:00"], ANA], ["awaiting_substitution_approval", ["2026-12-07", "07:30"], "system"]],
    payment: { provider: "bank_transfer", status: "approved", created: ["2026-12-05", "17:30"], approved: ["2026-12-05", "18:45"], verifiedBy: OWNER, reference: "DEMO-SPEI-0002" },
    substitution: { itemSlug: "rib-eye", proposed: ["carne-hamburguesa", 2], status: "pending", requested: ["2026-12-07", "07:30"], requestedBy: ANA },
  },
  {
    n: 108, customerId: "cus-david", propertyId: "dir-tortuga", locale: "en", placed: ["2026-12-06", "08:00"],
    arrival: "2026-12-09", departure: "2026-12-16", guests: 10, delivery: ["2026-12-09", "morning"], couponId: "cpn-isla",
    items: [["rib-eye", 2], ["aceite-oliva", 1], ["chocolate-amargo", 2], ["mezcla-nueces", 1], ["miel-abeja", 1]],
    timeline: [["pending_payment", ["2026-12-06", "08:00"], "system"], ["payment_confirmed", ["2026-12-06", "08:04"], "webhook"]],
    payment: { provider: "mercadopago", status: "approved", created: ["2026-12-06", "08:01"], approved: ["2026-12-06", "08:04"] },
    delivery_: { assignee: ISLA_DRIVER },
  },
  {
    n: 109, customerId: "cus-laura", propertyId: "dir-coral", locale: "es", placed: ["2026-12-06", "12:00"],
    arrival: "2026-12-03", departure: "2026-12-10", guests: 6, delivery: ["2026-12-09", "midday"],
    items: [["agua-natural", 2], ["tocino", 1], ["huevo", 1], ["bolillos", 1]],
    timeline: [["pending_payment", ["2026-12-06", "12:00"], "system"], ["payment_confirmed", ["2026-12-06", "13:20"], OWNER]],
    payment: { provider: "bank_transfer", status: "approved", created: ["2026-12-06", "12:00"], approved: ["2026-12-06", "13:20"], verifiedBy: OWNER, reference: "DEMO-SPEI-0003" },
  },
  {
    n: 110, customerId: "cus-carlos", propertyId: "dir-marea", locale: "es", placed: ["2026-12-07", "09:00"],
    arrival: "2026-12-08", departure: "2026-12-11", guests: 3, delivery: ["2026-12-09", "afternoon"], couponId: "cpn-bienvenida",
    items: [["arroz", 1], ["frijol-negro", 1], ["pasta", 2], ["jitomate", 1], ["agua-natural", 2], ["aceite-oliva", 1]],
    timeline: [["pending_payment", ["2026-12-07", "09:00"], "system"]],
    payment: { provider: "bank_transfer", status: "pending", created: ["2026-12-07", "09:00"] },
  },
  {
    n: 111, customerId: "cus-jennifer", propertyId: "dir-horizonte", locale: "en", placed: ["2026-12-07", "08:30"],
    arrival: "2026-12-08", departure: "2026-12-15", guests: 5, delivery: ["2026-12-10", "morning"],
    items: [["protector-solar", 1], ["gel-aloe", 1], ["agua-natural", 2], ["platano", 1]],
    timeline: [["pending_payment", ["2026-12-07", "08:30"], "system"]],
    payment: { provider: "mercadopago", status: "in_process", created: ["2026-12-07", "08:32"] },
  },
  {
    n: 112, customerId: "cus-david", propertyId: "dir-tortuga", locale: "en", placed: ["2026-12-07", "07:00"],
    arrival: "2026-12-09", departure: "2026-12-16", guests: 10, delivery: ["2026-12-10", "midday"],
    items: [["cafe-molido", 1], ["leche-entera", 2], ["galletas", 1]],
    timeline: [["pending_payment", ["2026-12-07", "07:00"], "system"]],
    payment: { provider: "mercadopago", status: "rejected", created: ["2026-12-07", "07:03"] },
  },
  {
    n: 113, customerId: "cus-andrea", propertyId: "dir-coral", locale: "es", placed: ["2026-12-04", "10:00"],
    arrival: "2026-12-09", departure: "2026-12-16", guests: 6, delivery: ["2026-12-09", "morning"], couponId: "cpn-bienvenida",
    items: [["protector-solar", 1], ["agua-natural", 2], ["totopos", 1]],
    timeline: [["pending_payment", ["2026-12-04", "10:00"], "system"], ["cancelled", ["2026-12-04", "12:15"], "system", "Vencido sin pago (plazo de 2 h)."]],
    payment: { provider: "mercadopago", status: "cancelled", created: ["2026-12-04", "10:02"] },
  },
  {
    n: 114, customerId: "cus-michael", propertyId: "dir-tortuga", locale: "en", placed: ["2026-12-02", "10:00"],
    arrival: "2026-12-05", departure: "2026-12-12", guests: 4, delivery: ["2026-12-05", "midday"],
    items: [["shampoo", 1], ["jabon-manos", 1], ["detergente-ropa", 1], ["papel-higienico", 1], ["limpiador-multiusos", 1]],
    timeline: [["pending_payment", ["2026-12-02", "10:00"], "system"], ["payment_confirmed", ["2026-12-02", "10:05"], "webhook"], ["cancelled", ["2026-12-03", "09:00"], ANA, "Solicitud del cliente: pedido duplicado (ejemplo)."]],
    payment: { provider: "mercadopago", status: "approved", created: ["2026-12-02", "10:01"], approved: ["2026-12-02", "10:05"] },
    cancelRefund: { when: ["2026-12-03", "09:00"], by: ANA, reason: "Cancelación del pedido (ejemplo)." },
  },
];

const actorFields = (actor: Actor): { userId: string | null; source: ActorSource } =>
  actor === "system" ? { userId: null, source: "system" } : actor === "webhook" ? { userId: null, source: "webhook" } : { userId: actor, source: "admin" };

function buildDatabase(): DemoDatabase {
  const db: DemoDatabase = {
    users,
    categories: [...parentCategories, ...subcategories],
    products,
    productImages: [],
    productHighlights: [],
    productCosts: [],
    taxProfiles,
    settings,
    exchangeRates,
    deliverySlots,
    villas,
    directory,
    customers: [],
    orders: [],
    orderItems: [],
    orderHistory: [],
    deliveries: [],
    substitutions: [],
    payments: [],
    paymentHistory: [],
    refunds: [],
    coupons,
    couponRedemptions: [],
    audit: [],
  };

  let auditId = 1;
  const audit = (entry: Omit<AuditEntry, "id" | "temporary">) => {
    db.audit.push({ ...entry, id: `aud-${auditId++}`, temporary: false });
  };

  for (const spec of ORDER_SPECS) {
    const orderId = `ord-${spec.n}`;
    const orderNumber = `${settings.orderNumberPrefix}000${spec.n}`;
    const customer = customerList.find((item) => item.id === spec.customerId)!;
    const property = directory.find((item) => item.id === spec.propertyId)!;
    const slot = deliverySlots.find((item) => item.code === spec.delivery[1])!;
    const window = deliveryWindow(spec.delivery[0], slot);
    const placedAt = at(...spec.placed);

    // Líneas e importes (con las reglas centralizadas).
    const priced = spec.items.map(([slug, quantity], index) => ({
      id: `oi-${spec.n}-${index + 1}`,
      unitPriceCents: productBySlug(slug).priceCents,
      quantity,
    }));
    const itemsSubtotal = priced.reduce((sum, line) => sum + line.unitPriceCents * line.quantity, 0);
    const coupon = spec.couponId ? coupons.find((item) => item.id === spec.couponId)! : null;
    const discount = coupon ? couponDiscount(coupon, itemsSubtotal, settings.deliveryFeeCents).itemsDiscountCents : 0;
    const totals = computeOrderTotals({ lines: priced, discountCents: discount, deliveryFeeCents: settings.deliveryFeeCents });
    const shares = distributeDiscount(priced, totals.discountCents);

    const items: OrderItem[] = spec.items.map(([slug, quantity, status], index) => {
      const product = productBySlug(slug);
      const id = `oi-${spec.n}-${index + 1}`;
      const subtotal = product.priceCents * quantity;
      return {
        id,
        orderId,
        lineNumber: index + 1,
        productId: product.id,
        productName: product.name,
        unitLabel: product.unitLabel,
        sku: product.sku,
        categoryNameEs: categoryNameEs(product.categoryId),
        quantity,
        unitPriceCents: product.priceCents,
        lineSubtotalCents: subtotal,
        lineDiscountCents: shares[id],
        lineTotalCents: subtotal - shares[id],
        taxProfileCode: "PENDIENTE",
        status: status ?? "pending",
        substitutesItemId: null,
      };
    });

    // Historial de estados.
    spec.timeline.forEach(([status, when, actor, reason], index) => {
      const { userId, source } = actorFields(actor);
      const fromStatus = index === 0 ? null : spec.timeline[index - 1][0];
      db.orderHistory.push({
        id: `osh-${spec.n}-${index + 1}`,
        orderId,
        fromStatus,
        toStatus: status,
        changedBy: userId,
        source,
        reason: reason ?? null,
        createdAt: at(...when),
      });
      audit({
        occurredAt: at(...when),
        actorUserId: userId,
        actorSource: source,
        action: index === 0 ? "insert" : "status_change",
        tableName: "orders",
        recordId: orderId,
        recordLabel: orderNumber,
        oldData: fromStatus ? { status: fromStatus } : null,
        newData: { status, ...(reason ? { reason } : {}) },
      });
    });
    const timelineAt = (target: OrderStatus) => {
      const entry = spec.timeline.find(([status]) => status === target);
      return entry ? at(...entry[1]) : null;
    };
    const finalEntry = spec.timeline[spec.timeline.length - 1];

    // Pago (un intento por pedido en la demostración).
    const paymentId = `pay-${spec.n}-1`;
    const p = spec.payment;
    const settled = p.status === "approved";
    const payment: Payment = {
      id: paymentId,
      orderId,
      providerCode: p.provider,
      method: p.provider === "mercadopago" ? "checkout_pro" : "bank_transfer",
      status: p.status,
      amountCents: totals.totalCents,
      currency: "MXN",
      capturedAmountCents: settled ? totals.totalCents : null,
      refundedAmountCents: 0,
      providerPaymentId: p.provider === "mercadopago" && p.status !== "pending" ? `DEMO-MP-${spec.n}` : null,
      transferReference: p.reference ?? null,
      proofChannel: "whatsapp",
      verifiedBy: p.verifiedBy ?? null,
      verifiedAt: p.verifiedBy && p.approved ? at(...p.approved) : null,
      approvedAt: p.approved ? at(...p.approved) : null,
      createdAt: at(...p.created),
    };
    let paymentHistoryId = 1;
    const paymentChange = (from: PaymentStatus | null, to: PaymentStatus, when: string, source: "webhook" | "admin" | "system", by: string | null) =>
      db.paymentHistory.push({ id: `psh-${spec.n}-${paymentHistoryId++}`, paymentId, fromStatus: from, toStatus: to, source, changedBy: by, createdAt: when });
    paymentChange(null, "pending", payment.createdAt, "system", null);
    if (p.status === "in_process") paymentChange("pending", "in_process", at(p.created[0], "08:33"), "webhook", null);
    if (p.status === "rejected") paymentChange("pending", "rejected", at(p.created[0], "07:05"), "webhook", null);
    if (p.status === "cancelled") paymentChange("pending", "cancelled", at(...finalEntry[1]), "system", null);
    if (settled && p.approved) {
      paymentChange("pending", "approved", at(...p.approved), p.verifiedBy ? "admin" : "webhook", p.verifiedBy ?? null);
      if (p.verifiedBy) {
        audit({ occurredAt: at(...p.approved), actorUserId: p.verifiedBy, actorSource: "admin", action: "update", tableName: "payments", recordId: paymentId, recordLabel: orderNumber, oldData: { status: "pending" }, newData: { status: "approved", transfer_reference: p.reference } });
      }
    }

    const addRefund = (amount: number, reason: string, when: string, by: string, substitutionRequestId: string | null) => {
      const refundId = `ref-${spec.n}-${db.refunds.filter((item) => item.orderId === orderId).length + 1}`;
      db.refunds.push({ id: refundId, paymentId, orderId, amountCents: amount, reason, substitutionRequestId, status: "succeeded", requestedBy: by, processedAt: when, createdAt: when });
      const before = payment.status;
      payment.refundedAmountCents += amount;
      payment.status = paymentStatusAfterRefund(payment.capturedAmountCents ?? 0, payment.refundedAmountCents);
      paymentChange(before, payment.status, when, "admin", by);
      audit({ occurredAt: when, actorUserId: by, actorSource: "admin", action: "insert", tableName: "refunds", recordId: refundId, recordLabel: orderNumber, oldData: null, newData: { amount_cents: amount, reason } });
    };

    // Sustitución.
    if (spec.substitution) {
      const s = spec.substitution;
      const item = items.find((line) => productBySlug(s.itemSlug).id === line.productId)!;
      const proposedProduct = s.proposed ? productBySlug(s.proposed[0]) : null;
      const proposed = proposedProduct && s.proposed ? { unitPriceCents: proposedProduct.priceCents, quantity: s.proposed[1] } : null;
      const requestedAt = at(...s.requested);
      const request: SubstitutionRequest = {
        id: `sub-${spec.n}-1`,
        orderId,
        orderItemId: item.id,
        proposedProductId: proposedProduct?.id ?? null,
        proposedName: proposedProduct?.name ?? null,
        proposedQuantity: proposed?.quantity ?? null,
        proposedUnitPriceCents: proposed?.unitPriceCents ?? null,
        priceDifferenceCents: priceDifferenceCents(item.lineSubtotalCents, proposed, item.lineDiscountCents),
        status: s.status,
        requestedBy: s.requestedBy,
        requestedAt,
        expiresAt: substitutionExpiresAt(requestedAt, settings.substitutionResponseHours),
        respondedAt: s.responded ? at(...s.responded) : null,
        responseChannel: s.channel ?? null,
        responseRecordedBy: s.recordedBy ?? null,
        responseEvidence: s.evidence ?? null,
      };
      db.substitutions.push(request);
      audit({ occurredAt: requestedAt, actorUserId: s.requestedBy, actorSource: "admin", action: "insert", tableName: "substitution_requests", recordId: request.id, recordLabel: orderNumber, oldData: null, newData: { order_item: item.productName.es, proposed: proposedProduct?.name.es ?? null } });

      if (s.status === "pending") {
        item.status = "unavailable";
      } else if (s.status === "approved" || s.status === "rejected" || s.status === "expired") {
        const result = resolveSubstitution({
          outcome: s.status,
          hasProposedProduct: proposedProduct !== null,
          originalLineTotalCents: item.lineTotalCents,
          priceDifferenceCents: request.priceDifferenceCents,
        });
        item.status = result.originalItemStatus;
        const respondedAt = request.respondedAt ?? request.expiresAt;
        if (result.createsReplacementLine && proposedProduct && proposed) {
          const subtotal = proposed.unitPriceCents * proposed.quantity;
          items.push({
            id: `oi-${spec.n}-${items.length + 1}`,
            orderId,
            lineNumber: items.length + 1,
            productId: proposedProduct.id,
            productName: proposedProduct.name,
            unitLabel: proposedProduct.unitLabel,
            sku: proposedProduct.sku,
            categoryNameEs: categoryNameEs(proposedProduct.categoryId),
            quantity: proposed.quantity,
            unitPriceCents: proposed.unitPriceCents,
            lineSubtotalCents: subtotal,
            lineDiscountCents: 0,
            lineTotalCents: subtotal,
            taxProfileCode: "PENDIENTE",
            status: "purchased",
            substitutesItemId: item.id,
          });
        }
        if (result.refundCents > 0) {
          addRefund(result.refundCents, s.status === "approved" ? "Sustituto más barato" : "Sustitución rechazada: artículo retirado", respondedAt, s.recordedBy ?? s.requestedBy, request.id);
        }
      }
    }

    if (spec.cancelRefund) {
      addRefund(payment.capturedAmountCents ?? 0, spec.cancelRefund.reason, at(...spec.cancelRefund.when), spec.cancelRefund.by, null);
    }

    db.payments.push(payment);
    db.orderItems.push(...items);

    const status = finalEntry[0];
    const order: Order = {
      id: orderId,
      orderNumber,
      source: "online",
      createdBy: null,
      customerId: customer.id,
      status,
      paymentStatus: summarizeOrderPaymentStatus([payment]),
      locale: spec.locale,
      customerName: customer.fullName,
      customerEmail: customer.email,
      customerPhone: customer.phone,
      propertyName: property.name,
      deliveryAddress: property.address,
      arrivalDate: spec.arrival,
      arrivalTime: null,
      departureDate: spec.departure,
      guests: spec.guests,
      deliveryInstructions: spec.instructions ?? null,
      deliveryDate: spec.delivery[0],
      deliverySlotId: slot.id,
      deliverySlotLabel: slot.label,
      deliveryWindowStart: window.start,
      deliveryWindowEnd: window.end,
      itemsSubtotalCents: totals.itemsSubtotalCents,
      discountCents: totals.discountCents,
      deliveryFeeCents: totals.deliveryFeeCents,
      totalCents: totals.totalCents,
      couponId: coupon?.id ?? null,
      couponCodeSnapshot: coupon?.code ?? null,
      displayCurrency: spec.locale === "en" ? "USD" : "MXN",
      exchangeRateSnapshot: spec.locale === "en" ? 17.95 : null,
      placedAt,
      paymentDueAt: paymentDueAt(placedAt, settings.unpaidOrderExpiryHours),
      paidAt: timelineAt("payment_confirmed"),
      deliveredAt: timelineAt("delivered"),
      cancelledAt: timelineAt("cancelled"),
      cancellationReason: status === "cancelled" ? (finalEntry[3] ?? null) : null,
      internalNotes: spec.internalNotes ?? null,
    };
    db.orders.push(order);

    if (coupon) {
      const redemption: CouponRedemption = {
        id: `red-${spec.n}`,
        couponId: coupon.id,
        orderId,
        customerEmail: customer.email,
        discountCents: totals.discountCents,
        status: order.paidAt ? "confirmed" : status === "cancelled" ? "released" : "reserved",
      };
      db.couponRedemptions.push(redemption);
    }

    if (status !== "cancelled") {
      const d = spec.delivery_;
      db.deliveries.push({
        orderId,
        assignee: d?.assignee ?? null,
        dispatchedAt: d?.dispatched ? at(...d.dispatched) : null,
        deliveredAt: d?.delivered ? at(...d.delivered) : null,
        receivedByName: d?.receivedBy ?? null,
        deliveryProofReference: null,
        notes: d?.notes ?? null,
      });
    }
  }

  // Clientes: alta con su primer pedido.
  db.customers = customerList.map((customer) => {
    const first = db.orders.filter((order) => order.customerId === customer.id).map((order) => order.placedAt).sort()[0];
    return { ...customer, createdAt: first ?? DEMO_NOW };
  });

  // Otros cambios administrativos de ejemplo.
  for (const rate of exchangeRates) {
    audit({ occurredAt: rate.createdAt, actorUserId: rate.setBy, actorSource: "admin", action: "insert", tableName: "exchange_rates", recordId: rate.id, recordLabel: `USD ${rate.mxnPerUnit}`, oldData: null, newData: { mxn_per_unit: rate.mxnPerUnit } });
  }
  for (const coupon of coupons) {
    audit({ occurredAt: coupon.createdAt, actorUserId: coupon.createdBy, actorSource: "admin", action: "insert", tableName: "coupons", recordId: coupon.id, recordLabel: coupon.code, oldData: null, newData: { is_active: coupon.isActive } });
  }
  audit({ occurredAt: at("2026-12-06", "10:00"), actorUserId: ANA, actorSource: "admin", action: "update", tableName: "products", recordId: "prd-jamon-serrano", recordLabel: "Jamón serrano rebanado", oldData: { availability: "available" }, newData: { availability: "unavailable" } });
  audit({ occurredAt: at("2026-12-01", "09:00"), actorUserId: OWNER, actorSource: "admin", action: "update", tableName: "store_settings", recordId: "1", recordLabel: "store_settings", oldData: null, newData: { unpaid_order_expiry_hours: 2, substitution_response_hours: 2 } });
  audit({ occurredAt: at("2026-11-28", "18:30"), actorUserId: OWNER, actorSource: "admin", action: "update", tableName: "admin_users", recordId: DEMO_USER_IDS.admin3, recordLabel: "Marta · Soporte (demo)", oldData: { is_active: true }, newData: { is_active: false } });

  db.audit.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  return db;
}

/** Copia nueva e independiente de los datos de demostración. */
export function createDemoDatabase(): DemoDatabase {
  return structuredClone(SEED);
}

const SEED: DemoDatabase = buildDatabase();

/** Números de pedido de la demostración (para pre-generar las páginas de detalle). */
export const DEMO_ORDER_NUMBERS = SEED.orders.map((order) => order.orderNumber);
