import "server-only";
import nodemailer from "nodemailer";
import { buildAccessLinkMessage, type AccessLinkMessageInput } from "./access-link-message";

/**
 * Envío de invitaciones y restablecimientos por SMTP (Gmail con contraseña de
 * aplicación). Solo lo llaman las acciones del Owner (remote/users.ts), que ya
 * verificaron users.manage + MFA, y solo después de que la base emitió el
 * enlace.
 *
 * Seguridad:
 * - Las credenciales salen de variables de entorno (ver .env.example y
 *   docs/USUARIOS.md); nunca del código ni de la base.
 * - No se registra el destinatario, el asunto, el cuerpo ni el enlace: solo
 *   un código de error corto. El registro interno de nodemailer va apagado.
 * - Sin la configuración completa o con INVITE_EMAIL_ENABLED distinto de
 *   "true", no se envía nada y el Owner copia el enlace a mano.
 */

export type EmailStatus = "sent" | "failed" | "disabled";
export type EmailOutcome = { status: "sent" } | { status: "disabled" } | { status: "failed"; error: EmailError };
export type EmailError = "auth_failed" | "timeout" | "connection_failed" | "rejected" | "send_failed";

type SmtpConfig = { host: string; port: number; secure: boolean; user: string; pass: string; from: string };

const DEFAULT_HOST = "smtp.gmail.com";
const DEFAULT_PORT = 465;

/** Configuración SMTP desde el entorno, o null si el envío está apagado o incompleto. */
export function readSmtpConfig(env: NodeJS.ProcessEnv = process.env): SmtpConfig | null {
  if (env.INVITE_EMAIL_ENABLED?.trim() !== "true") return null;
  const user = env.GMAIL_SMTP_USER?.trim() ?? "";
  // Google muestra la contraseña de aplicación en grupos de 4 con espacios.
  const pass = (env.GMAIL_SMTP_APP_PASSWORD ?? "").replace(/\s+/g, "");
  const from = env.INVITE_EMAIL_FROM?.trim() || (user ? `Vacation Pantry <${user}>` : "");
  if (!user || !pass || !from) return null;
  const port = Number(env.INVITE_SMTP_PORT?.trim() || DEFAULT_PORT);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) return null;
  const host = env.INVITE_SMTP_HOST?.trim() || DEFAULT_HOST;
  // TLS implícito en 465; STARTTLS obligatorio en los demás puertos (ver transporte).
  return { host, port, secure: port === 465, user, pass, from };
}

export function isAccessLinkEmailEnabled(): boolean {
  return readSmtpConfig() !== null;
}

/** Traduce el error de nodemailer a un código corto, sin datos del mensaje. */
export function classifySmtpError(cause: unknown): EmailError {
  const code = typeof cause === "object" && cause !== null ? String((cause as { code?: unknown }).code ?? "") : "";
  if (code === "EAUTH") return "auth_failed";
  if (code === "ETIMEDOUT") return "timeout";
  if (code === "ECONNECTION" || code === "ESOCKET" || code === "EDNS" || code === "ETLS") return "connection_failed";
  if (code === "EENVELOPE" || code === "EMESSAGE") return "rejected";
  return "send_failed";
}

/**
 * Envía el enlace. Espera a que termine (en Vercel la función puede detenerse
 * al responder) y nunca lanza: devuelve el resultado para registrarlo.
 */
export async function sendAccessLinkEmail(input: AccessLinkMessageInput): Promise<EmailOutcome> {
  const config = readSmtpConfig();
  if (!config) return { status: "disabled" };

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

  const message = buildAccessLinkMessage(input);
  try {
    await transport.sendMail({ from: config.from, to: input.to, subject: message.subject, text: message.text, html: message.html });
    return { status: "sent" };
  } catch (cause) {
    const error = classifySmtpError(cause);
    console.error("[email] envío de enlace de acceso falló", { error });
    return { status: "failed", error };
  } finally {
    transport.close();
  }
}
