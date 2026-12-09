/**
 * Interfaz común de pasarelas de pago (V2 14). Agregar Stripe = nueva
 * implementación de esta interfaz y una ruta de webhook; no cambia tablas.
 */
export type InternalPaymentStatus =
  | "pending"
  | "in_process"
  | "approved"
  | "rejected"
  | "partially_refunded"
  | "refunded"
  | "cancelled";

export type CreateCheckoutInput = {
  orderId: string;
  orderNumber: string;
  totalCents: number;
  payerEmail: string;
  idempotencyKey: string;
  returnUrl: string;
  notificationUrl: string;
  expiresAt: string | null;
};

export type CheckoutSession = { checkoutId: string; redirectUrl: string };

/** Pago consultado en la API de la pasarela (fuente de verdad, V2 6.3.3). */
export type ProviderPayment = {
  providerPaymentId: string;
  orderId: string | null;
  status: InternalPaymentStatus;
  providerStatus: string;
  providerStatusDetail: string | null;
  amountCents: number;
  currency: string;
  refundedCents: number;
  feeCents: number | null;
  netReceivedCents: number | null;
  payerEmail: string | null;
  checkoutId: string | null;
  /** Mediación o contracargo: se conserva el estado y se alerta (D-05). */
  alert: string | null;
  raw: Record<string, unknown>;
};

export type WebhookEvent = {
  eventId: string;
  topic: string | null;
  resourceId: string | null;
  signatureValid: boolean;
  payload: Record<string, unknown>;
};

export type ProviderRefund = { providerRefundId: string; status: "processing" | "succeeded" | "failed" };

export interface PaymentProvider {
  readonly code: string;
  createCheckout(input: CreateCheckoutInput): Promise<CheckoutSession>;
  getPayment(providerPaymentId: string): Promise<ProviderPayment>;
  refund(providerPaymentId: string, amountCents: number, idempotencyKey: string): Promise<ProviderRefund>;
  parseWebhook(request: { url: string; headers: Headers; body: string }): WebhookEvent;
}

/** Centavos → importe con exactamente 2 decimales (V2 13.2). */
export const centsToAmount = (cents: number): number => Number((cents / 100).toFixed(2));
/** Importe de la pasarela → centavos enteros. */
export const amountToCents = (amount: unknown): number => Math.round(Number(amount ?? 0) * 100);
