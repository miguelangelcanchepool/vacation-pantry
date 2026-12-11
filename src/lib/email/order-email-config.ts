/**
 * Configuración del correo de confirmación de pedidos: Gmail API con OAuth 2.0,
 * solo con el permiso gmail.send (ver .env.example).
 */

export type GmailApiConfig = {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  sender: string;
  from: string;
  /** Endpoint de tokens de Google (renovación del access token). */
  tokenUrl: string;
  /** Endpoint de envío de Gmail API (users.messages.send). */
  sendUrl: string;
};

export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GMAIL_SEND_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";

const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

/**
 * Solo pruebas locales: un servidor simulado de Google en esta misma máquina.
 * Desplegado (Vercel o APP_ENV=production) se ignora siempre, y nunca se acepta
 * otro host: las credenciales solo pueden viajar a Google o a localhost.
 */
function localOverride(value: string | undefined, env: NodeJS.ProcessEnv): string | null {
  const deployed = Boolean(env.VERCEL_ENV?.trim()) || env.APP_ENV?.trim().toLowerCase() === "production";
  if (deployed || !value?.trim()) return null;
  try {
    const url = new URL(value.trim());
    const loopback = url.hostname === "127.0.0.1" || url.hostname === "localhost";
    return loopback && (url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Configuración desde el entorno, o null si el envío está apagado o incompleto. */
export function readOrderEmailConfig(env: NodeJS.ProcessEnv = process.env): GmailApiConfig | null {
  if (env.ORDER_EMAIL_ENABLED?.trim() !== "true") return null;
  const sender = env.GMAIL_SENDER?.trim() ?? "";
  const clientId = env.GMAIL_OAUTH_CLIENT_ID?.trim() ?? "";
  const clientSecret = env.GMAIL_OAUTH_CLIENT_SECRET?.trim() ?? "";
  const refreshToken = env.GMAIL_OAUTH_REFRESH_TOKEN?.trim() ?? "";
  if (!EMAIL.test(sender) || !clientId || !clientSecret || !refreshToken) return null;
  const from = env.ORDER_EMAIL_FROM?.trim() || `Vacation Pantry <${sender}>`;
  return {
    clientId,
    clientSecret,
    refreshToken,
    sender,
    from,
    tokenUrl: localOverride(env.GMAIL_OAUTH_TOKEN_URL, env) ?? GOOGLE_TOKEN_URL,
    sendUrl: localOverride(env.GMAIL_API_SEND_URL, env) ?? GMAIL_SEND_URL,
  };
}
