import { createHash } from "node:crypto";
import nodemailer from "nodemailer";
import type { EmailError, EmailOutcome } from "./access-link-email";
import type { GmailApiConfig } from "./order-email-config";

/**
 * Envío por Gmail API (users.messages.send) con OAuth 2.0 y permiso gmail.send.
 *
 * - El access token (≈1 h) se obtiene y se renueva solo con el refresh token;
 *   se guarda en memoria del proceso, nunca en disco ni en registros.
 * - Si Google responde 401 (token vencido o revocado antes de tiempo), se
 *   descarta, se pide uno nuevo y se reintenta una sola vez.
 * - Nunca lanza y nunca registra: devuelve un código corto. Ni las respuestas
 *   de Google ni las credenciales salen de esta función.
 */

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;
export type GmailMessage = { to: string; subject: string; text: string; html: string };

const TIMEOUT_MS = 15_000;
/** Margen para no usar un token a punto de vencer. */
const EXPIRY_MARGIN_MS = 60_000;

class GmailFailure extends Error {
  readonly code: EmailError;
  constructor(code: EmailError) {
    super(code);
    this.code = code;
  }
}

const cache = new Map<string, { token: string; expiresAt: number }>();

/** Llave de caché sin guardar las credenciales en claro. */
function cacheKey(config: GmailApiConfig): string {
  return createHash("sha256").update(`${config.tokenUrl}\n${config.clientId}\n${config.refreshToken}`).digest("hex");
}

/** Solo para pruebas: olvida los access tokens guardados. */
export function clearGmailTokenCache(): void {
  cache.clear();
}

function networkFailure(cause: unknown): GmailFailure {
  const name = typeof cause === "object" && cause !== null ? String((cause as { name?: unknown }).name ?? "") : "";
  return new GmailFailure(name === "TimeoutError" || name === "AbortError" ? "timeout" : "connection_failed");
}

async function request(fetchImpl: FetchLike, url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetchImpl(url, { ...init, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (cause) {
    throw networkFailure(cause);
  }
}

async function accessToken(config: GmailApiConfig, fetchImpl: FetchLike, now: () => number): Promise<string> {
  const key = cacheKey(config);
  const cached = cache.get(key);
  if (cached && cached.expiresAt - EXPIRY_MARGIN_MS > now()) return cached.token;

  const response = await request(fetchImpl, config.tokenUrl, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: config.refreshToken,
    }).toString(),
  });
  if (response.status >= 500) throw new GmailFailure("connection_failed");
  // 400 invalid_grant (refresh token revocado o vencido) / 401 invalid_client.
  if (!response.ok) throw new GmailFailure("auth_failed");
  const body = (await response.json().catch(() => null)) as { access_token?: unknown; expires_in?: unknown } | null;
  const token = typeof body?.access_token === "string" ? body.access_token : "";
  if (!token) throw new GmailFailure("auth_failed");
  const seconds = typeof body?.expires_in === "number" && body.expires_in > 0 ? body.expires_in : 3600;
  cache.set(key, { token, expiresAt: now() + seconds * 1000 });
  return token;
}

/** Mensaje MIME (texto + HTML) en base64url, como lo pide users.messages.send. */
export async function buildRawMessage(from: string, message: GmailMessage): Promise<string> {
  const composer = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: "windows", logger: false, debug: false });
  const info = await composer.sendMail({ from, to: message.to, subject: message.subject, text: message.text, html: message.html });
  return Buffer.from(info.message as Buffer).toString("base64url");
}

async function postMessage(config: GmailApiConfig, fetchImpl: FetchLike, token: string, raw: string): Promise<Response> {
  return request(fetchImpl, config.sendUrl, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ raw }),
  });
}

export async function sendGmailMessage(
  config: GmailApiConfig,
  message: GmailMessage,
  options: { fetch?: FetchLike; now?: () => number } = {},
): Promise<EmailOutcome> {
  const fetchImpl: FetchLike = options.fetch ?? ((url, init) => fetch(url, init));
  const now = options.now ?? Date.now;
  try {
    const raw = await buildRawMessage(config.from, message);
    let response = await postMessage(config, fetchImpl, await accessToken(config, fetchImpl, now), raw);
    if (response.status === 401) {
      cache.delete(cacheKey(config));
      response = await postMessage(config, fetchImpl, await accessToken(config, fetchImpl, now), raw);
    }
    if (response.ok) return { status: "sent" };
    if (response.status === 401 || response.status === 403) return { status: "failed", error: "auth_failed" };
    if (response.status >= 500) return { status: "failed", error: "connection_failed" };
    return { status: "failed", error: "rejected" };
  } catch (cause) {
    return { status: "failed", error: cause instanceof GmailFailure ? cause.code : "send_failed" };
  }
}
