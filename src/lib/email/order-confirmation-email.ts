import "server-only";
import nodemailer from "nodemailer";
import { siteUrl, trackingPath } from "@/lib/checkout/server";
import { getCustomerOrder } from "@/lib/orders/customer";
import { createSupabaseSecretClient } from "@/lib/supabase/admin";
import { classifySmtpError, type EmailOutcome } from "./access-link-email";
import { buildOrderConfirmationMessage } from "./order-confirmation-message";
import { readOrderEmailConfig } from "./order-email-config";

/**
 * Correo automático de confirmación de pedido (Gmail SMTP con contraseña de
 * aplicación). Lo programa placeOrder solo cuando la base acaba de crear el
 * pedido (created === true), así que un reintento con la misma llave de
 * idempotencia no lo repite.
 *
 * Aislado del pedido: nunca lanza; si falla, el pedido ya está guardado y el
 * cliente tiene su número y su enlace en pantalla.
 *
 * Seguridad:
 * - Credenciales solo desde variables de entorno (ver .env.example).
 * - Destinatario e importes salen de la base, no del navegador.
 * - No se registra el destinatario, el pedido, el cuerpo ni el enlace privado
 *   de seguimiento: solo un código de error corto. Logger de nodemailer apagado.
 */

export type OrderEmailOutcome = EmailOutcome | { status: "skipped"; reason: "order_not_found" | "no_recipient" };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function sendOrderConfirmationEmail(input: { orderNumber: string; accessToken: string; locale: "es" | "en" }): Promise<OrderEmailOutcome> {
  try {
    const config = readOrderEmailConfig();
    if (!config) return { status: "disabled" };

    // Pedido tal como quedó guardado (mismos datos que la página de seguimiento).
    const order = await getCustomerOrder(input.orderNumber, input.accessToken);
    const secret = createSupabaseSecretClient();
    if (!order || !secret) {
      console.error("[email] confirmación de pedido omitida", { reason: "order_not_found" });
      return { status: "skipped", reason: "order_not_found" };
    }
    const { data } = await secret.from("orders").select("customer_email").eq("id", order.orderId).single();
    const to = String(data?.customer_email ?? "").trim();
    if (!EMAIL.test(to)) {
      console.error("[email] confirmación de pedido omitida", { reason: "no_recipient" });
      return { status: "skipped", reason: "no_recipient" };
    }

    const message = buildOrderConfirmationMessage({
      order,
      trackingUrl: `${siteUrl()}${trackingPath(order.locale === "en" ? "en" : input.locale, order.orderNumber, input.accessToken)}`,
    });

    const local = config.host === "127.0.0.1" || config.host === "localhost";
    const transport = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      // Fuera de 465, exigir STARTTLS; solo un servidor de pruebas local puede omitirlo.
      requireTLS: !config.secure && !local,
      ignoreTLS: local && !config.secure,
      auth: { user: config.user, pass: config.pass },
      logger: false,
      debug: false,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
    try {
      await transport.sendMail({ from: config.from, to, subject: message.subject, text: message.text, html: message.html });
      return { status: "sent" };
    } catch (cause) {
      const error = classifySmtpError(cause);
      console.error("[email] confirmación de pedido falló", { error });
      return { status: "failed", error };
    } finally {
      transport.close();
    }
  } catch {
    console.error("[email] confirmación de pedido falló", { error: "send_failed" });
    return { status: "failed", error: "send_failed" };
  }
}
