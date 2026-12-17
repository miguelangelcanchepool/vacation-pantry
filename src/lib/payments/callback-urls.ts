/**
 * URLs que Mercado Pago usa para volver al sitio (back_urls) y para avisar
 * de un pago (notification_url).
 *
 * - Base: NEXT_PUBLIC_SITE_URL. En un Preview sin esa variable se usa la URL
 *   fija de la rama (VERCEL_BRANCH_URL), nunca localhost: Mercado Pago no
 *   acepta direcciones locales.
 * - Los Previews de Vercel están protegidos: el aviso de Mercado Pago solo
 *   llega al webhook con el parámetro de "Protection Bypass for Automation".
 *   No altera la firma: el manifiesto usa data.id, x-request-id y ts.
 */
type Env = Record<string, string | undefined>;

const LOCAL_URL = "http://localhost:3000";
export const MERCADOPAGO_WEBHOOK_PATH = "/api/webhooks/mercadopago";

export function paymentSiteUrl(env: Env = process.env): string {
  const configured = env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  const branch = env.VERCEL_ENV === "preview" ? env.VERCEL_BRANCH_URL?.trim() : undefined;
  return branch ? `https://${branch.replace(/^https?:\/\//, "").replace(/\/+$/, "")}` : LOCAL_URL;
}

export function mercadoPagoReturnUrl(path: string, env: Env = process.env): string {
  return `${paymentSiteUrl(env)}${path}`;
}

export function mercadoPagoNotificationUrl(env: Env = process.env): string {
  const url = new URL(`${paymentSiteUrl(env)}${MERCADOPAGO_WEBHOOK_PATH}`);
  const bypass = env.VERCEL_AUTOMATION_BYPASS_SECRET?.trim();
  // Solo en Preview: Production no está protegida y no debe llevar el parámetro.
  if (env.VERCEL_ENV === "preview" && bypass) url.searchParams.set("x-vercel-protection-bypass", bypass);
  return url.toString();
}
