import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import {
  amountToCents,
  centsToAmount,
  type CheckoutSession,
  type CreateCheckoutInput,
  type InternalPaymentStatus,
  type PaymentProvider,
  type ProviderPayment,
  type ProviderRefund,
  type WebhookEvent,
} from "./provider";

/**
 * Mercado Pago Checkout Pro con `fetch` directo (D-19, sin SDK).
 * Credenciales solo del servidor: MERCADOPAGO_ACCESS_TOKEN y
 * MERCADOPAGO_WEBHOOK_SECRET (V2 13.1). Sin ellas la pasarela queda inactiva.
 */
const API = "https://api.mercadopago.com";

export type MercadoPagoConfig = { accessToken: string; webhookSecret: string; environment: "sandbox" | "production" };

export function readMercadoPagoConfig(): MercadoPagoConfig | null {
  const accessToken = process.env.MERCADOPAGO_ACCESS_TOKEN?.trim();
  const webhookSecret = process.env.MERCADOPAGO_WEBHOOK_SECRET?.trim();
  const environment = process.env.MERCADOPAGO_ENVIRONMENT?.trim() === "production" ? "production" : "sandbox";
  if (!accessToken || !webhookSecret) return null;
  return { accessToken, webhookSecret, environment };
}

/** Correspondencia de estados (V2 8.2). */
export function mapMercadoPagoStatus(status: string, refundedCents: number): { status: InternalPaymentStatus; alert: string | null } {
  switch (status) {
    case "approved":
      return { status: refundedCents > 0 ? "partially_refunded" : "approved", alert: null };
    case "authorized":
    case "in_process":
      return { status: "in_process", alert: null };
    case "rejected":
      return { status: "rejected", alert: null };
    case "cancelled":
      return { status: "cancelled", alert: null };
    case "refunded":
      return { status: "refunded", alert: null };
    case "in_mediation":
    case "charged_back":
      // Se conserva como aprobado y se genera alerta (D-05).
      return { status: "approved", alert: status };
    default:
      return { status: "pending", alert: null };
  }
}

/** Estado de un reembolso de Mercado Pago. */
export function mapMercadoPagoRefundStatus(status: string | undefined): ProviderRefund["status"] {
  if (status === "approved") return "succeeded";
  if (status === "rejected" || status === "cancelled") return "failed";
  return "processing";
}

/**
 * Firma `x-signature` (V2 13.3.2): HMAC-SHA256 de
 * `id:{data.id};request-id:{x-request-id};ts:{ts};`, comparado en tiempo constante.
 */
export function verifyMercadoPagoSignature(input: {
  secret: string;
  signatureHeader: string | null;
  requestId: string | null;
  dataId: string | null;
}): boolean {
  if (!input.signatureHeader || !input.dataId) return false;
  const parts = Object.fromEntries(
    input.signatureHeader.split(",").map((part) => {
      const [key, ...rest] = part.split("=");
      return [key.trim(), rest.join("=").trim()];
    }),
  );
  const ts = parts.ts;
  const v1 = parts.v1;
  if (!ts || !v1 || !/^[0-9a-f]{64}$/i.test(v1)) return false;
  // MP indica usar data.id en minúsculas cuando es alfanumérico.
  const manifest = `id:${input.dataId.toLowerCase()};${input.requestId ? `request-id:${input.requestId};` : ""}ts:${ts};`;
  const expected = createHmac("sha256", input.secret).update(manifest).digest();
  const received = Buffer.from(v1, "hex");
  return received.length === expected.length && timingSafeEqual(received, expected);
}

export class MercadoPagoProvider implements PaymentProvider {
  readonly code = "mercadopago";

  private readonly config: MercadoPagoConfig;

  constructor(config: MercadoPagoConfig) {
    this.config = config;
  }

  get environment() {
    return this.config.environment;
  }

  private async request<T>(path: string, init: RequestInit & { idempotencyKey?: string } = {}): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${this.config.accessToken}`);
    headers.set("Content-Type", "application/json");
    if (init.idempotencyKey) headers.set("X-Idempotency-Key", init.idempotencyKey);
    const response = await fetch(`${API}${path}`, { ...init, headers, cache: "no-store", signal: AbortSignal.timeout(15_000) });
    if (!response.ok) {
      // No se reenvía el cuerpo (puede traer datos del pagador).
      throw new Error(`mercadopago_http_${response.status}`);
    }
    return (await response.json()) as T;
  }

  async createCheckout(input: CreateCheckoutInput): Promise<CheckoutSession> {
    const body = {
      items: [
        {
          id: input.orderNumber,
          title: `Pedido ${input.orderNumber} · Vacation Pantry`,
          quantity: 1,
          unit_price: centsToAmount(input.totalCents),
          currency_id: "MXN",
        },
      ],
      external_reference: input.orderId,
      payer: { email: input.payerEmail },
      notification_url: input.notificationUrl,
      back_urls: { success: input.returnUrl, pending: input.returnUrl, failure: input.returnUrl },
      auto_return: "approved",
      // D-10: sin efectivo (OXXO) ni pagos en cajero al lanzamiento.
      payment_methods: { excluded_payment_types: [{ id: "ticket" }, { id: "atm" }], installments: 1 },
      statement_descriptor: "VACATIONPANTRY",
      ...(input.expiresAt ? { expires: true, expiration_date_to: input.expiresAt } : {}),
    };
    const preference = await this.request<{ id: string; init_point: string; sandbox_init_point?: string }>(
      "/checkout/preferences",
      { method: "POST", body: JSON.stringify(body), idempotencyKey: input.idempotencyKey },
    );
    const redirectUrl =
      this.config.environment === "sandbox" && preference.sandbox_init_point ? preference.sandbox_init_point : preference.init_point;
    return { checkoutId: preference.id, redirectUrl };
  }

  async getPayment(providerPaymentId: string): Promise<ProviderPayment> {
    if (!/^\d{1,30}$/.test(providerPaymentId)) throw new Error("mercadopago_invalid_payment_id");
    const payment = await this.request<Record<string, unknown>>(`/v1/payments/${providerPaymentId}`);
    const refundedCents = amountToCents(payment.transaction_amount_refunded);
    const providerStatus = String(payment.status ?? "pending");
    const mapped = mapMercadoPagoStatus(providerStatus, refundedCents);
    const fees = Array.isArray(payment.fee_details) ? (payment.fee_details as Array<{ amount?: number }>) : [];
    const details = (payment.transaction_details ?? {}) as { net_received_amount?: number };
    const payer = (payment.payer ?? {}) as { email?: string };
    const order = (payment.order ?? {}) as { id?: string | number };
    // raw_last_response sin datos de tarjeta ni del pagador (V2 4.7).
    const raw = Object.fromEntries(Object.entries(payment).filter(([key]) => !["card", "payer", "additional_info"].includes(key)));
    return {
      providerPaymentId: String(payment.id),
      orderId: typeof payment.external_reference === "string" ? payment.external_reference : null,
      status: mapped.status,
      providerStatus,
      providerStatusDetail: typeof payment.status_detail === "string" ? payment.status_detail : null,
      amountCents: amountToCents(payment.transaction_amount),
      currency: String(payment.currency_id ?? ""),
      refundedCents,
      feeCents: fees.length ? fees.reduce((sum, fee) => sum + amountToCents(fee.amount), 0) : null,
      netReceivedCents: details.net_received_amount !== undefined ? amountToCents(details.net_received_amount) : null,
      payerEmail: typeof payer.email === "string" ? payer.email : null,
      checkoutId: order.id !== undefined ? String(order.id) : null,
      alert: mapped.alert,
      raw,
    };
  }

  async refund(providerPaymentId: string, amountCents: number, idempotencyKey: string): Promise<ProviderRefund> {
    const refund = await this.request<{ id: number | string; status?: string }>(`/v1/payments/${providerPaymentId}/refunds`, {
      method: "POST",
      body: JSON.stringify({ amount: centsToAmount(amountCents) }),
      idempotencyKey,
    });
    return { providerRefundId: String(refund.id), status: mapMercadoPagoRefundStatus(refund.status) };
  }

  /**
   * Pagos de un pedido (conciliación, V2 7.5): búsqueda por external_reference
   * cuando la notificación nunca llegó. Devuelve los ids más recientes primero.
   */
  async findPaymentIdsByOrder(orderId: string): Promise<string[]> {
    if (!/^[0-9a-f-]{36}$/i.test(orderId)) throw new Error("mercadopago_invalid_reference");
    const query = new URLSearchParams({ external_reference: orderId, sort: "date_created", criteria: "desc", limit: "10" });
    const result = await this.request<{ results?: Array<{ id?: number | string }> }>(`/v1/payments/search?${query}`);
    return (result.results ?? []).map((payment) => String(payment.id ?? "")).filter((id) => /^\d{1,30}$/.test(id));
  }

  /** Estado de un reembolso solicitado antes (los que quedaron "en proceso"). */
  async getRefund(providerPaymentId: string, providerRefundId: string): Promise<ProviderRefund> {
    if (!/^\d{1,30}$/.test(providerPaymentId) || !/^\d{1,30}$/.test(providerRefundId)) throw new Error("mercadopago_invalid_refund_id");
    const refund = await this.request<{ id: number | string; status?: string }>(
      `/v1/payments/${providerPaymentId}/refunds/${providerRefundId}`,
    );
    return { providerRefundId: String(refund.id), status: mapMercadoPagoRefundStatus(refund.status) };
  }

  parseWebhook(request: { url: string; headers: Headers; body: string }): WebhookEvent {
    const url = new URL(request.url);
    let payload: Record<string, unknown> = {};
    try {
      payload = request.body ? (JSON.parse(request.body) as Record<string, unknown>) : {};
    } catch {
      payload = {};
    }
    const data = (payload.data ?? {}) as { id?: string | number };
    const dataId = url.searchParams.get("data.id") ?? (data.id !== undefined ? String(data.id) : null);
    const topic = url.searchParams.get("type") ?? url.searchParams.get("topic") ?? (typeof payload.type === "string" ? payload.type : null);
    const requestId = request.headers.get("x-request-id");
    // El id de la notificación se repite en los reintentos de Mercado Pago (x-request-id puede cambiar).
    const eventId = payload.id !== undefined ? String(payload.id) : (requestId ?? `${topic ?? "unknown"}:${dataId ?? "none"}`);
    return {
      eventId,
      topic,
      resourceId: dataId,
      signatureValid: verifyMercadoPagoSignature({
        secret: this.config.webhookSecret,
        signatureHeader: request.headers.get("x-signature"),
        requestId,
        dataId,
      }),
      payload,
    };
  }
}

export function getMercadoPago(): MercadoPagoProvider | null {
  const config = readMercadoPagoConfig();
  return config ? new MercadoPagoProvider(config) : null;
}
