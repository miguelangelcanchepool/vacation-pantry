/**
 * Tipos del checkout compartidos entre navegador y servidor (sin secretos).
 */
export const PAYMENT_METHODS = ["mercadopago", "bank_transfer"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PROOF_CHANNELS = ["whatsapp", "email"] as const;
export type ProofChannel = (typeof PROOF_CHANNELS)[number];

/** Horario de entrega público (hora local de Cancún; días ISO 1 = lunes). */
export type DeliverySlotOption = {
  id: string;
  label: { es: string; en: string };
  startTime: string;
  endTime: string;
  weekdays: number[];
};

export type CheckoutOptions = {
  slots: DeliverySlotOption[];
  blackoutDates: string[];
  minLeadHours: number;
  deliveryFeeCents: number | null;
  paymentMethods: PaymentMethod[];
  /** El servidor puede crear pedidos (llave secreta configurada). */
  ordersEnabled: boolean;
  /** Nombres de villas publicadas, solo como sugerencia (V2 6.7: sin relación con el pedido). */
  propertySuggestions: string[];
};

export type CheckoutInput = {
  idempotencyKey: string;
  /** Secreto del enlace privado generado en el navegador (base64url, 32 bytes). */
  accessToken: string;
  locale: "es" | "en";
  displayCurrency: "MXN" | "USD";
  customer: { name: string; email: string; phone: string };
  stay: {
    propertyName: string;
    deliveryAddress: string;
    arrivalDate: string;
    arrivalTime: string | null;
    departureDate: string;
    guests: number | null;
    instructions: string | null;
  };
  deliveryDate: string;
  deliverySlotId: string;
  couponCode: string | null;
  paymentMethod: PaymentMethod;
  proofChannel: ProofChannel | null;
  privacyAccepted: boolean;
  items: Array<{ productId: string; quantity: number }>;
};

export type PlaceOrderResult =
  | { ok: true; orderNumber: string; trackingPath: string; redirectUrl: string | null }
  | { ok: false; error: string; field?: string };
