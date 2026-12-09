import "server-only";
import { timingSafeEqual } from "node:crypto";

/**
 * Autorización de las tareas programadas: encabezado
 * `Authorization: Bearer <CRON_SECRET>` (Vercel Cron lo envía solo).
 * - `unconfigured`: falta CRON_SECRET (la ruta responde 503).
 * - `denied`: secreto ausente o distinto (comparación en tiempo constante).
 */
export function checkCronAuthorization(header: string | null, configured: string | undefined): "ok" | "unconfigured" | "denied" {
  const expected = configured?.trim();
  // Un secreto corto se adivina: se exigen al menos 32 caracteres.
  if (!expected || expected.length < 32) return "unconfigured";
  const received = Buffer.from(header ?? "");
  const wanted = Buffer.from(`Bearer ${expected}`);
  return received.length === wanted.length && timingSafeEqual(received, wanted) ? "ok" : "denied";
}

export function cronResponse(status: "unconfigured" | "denied"): Response {
  return new Response(null, { status: status === "unconfigured" ? 503 : 401, headers: { "Cache-Control": "no-store" } });
}
