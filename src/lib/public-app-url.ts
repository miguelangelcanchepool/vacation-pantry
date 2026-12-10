/**
 * Dominio público de la aplicación para enlaces que se comparten fuera del
 * sitio (invitaciones y restablecimientos de acceso del personal).
 *
 * Nunca se deduce del host de la solicitud: sale de la configuración.
 * - Desplegado (Vercel Production y Preview, o APP_ENV=production): PUBLIC_APP_URL si es https y
 *   no apunta a la propia máquina; si no, el dominio de producción. Preview usa
 *   la misma base que Production, así que sus enlaces también deben abrir el
 *   portal público.
 * - Local: PUBLIC_APP_URL o NEXT_PUBLIC_SITE_URL; si no hay, localhost:3000.
 */
export const PRODUCTION_APP_URL = "https://vacation-pantry.vercel.app";
const LOCAL_APP_URL = "http://localhost:3000";
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "0.0.0.0"]);

type Env = Record<string, string | undefined>;

/** Origen (protocolo + host + puerto) de una URL base válida, o null. */
function originOf(value: string | undefined): URL | null {
  const raw = value?.trim().replace(/\/+$/, "");
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password || url.search || url.hash || url.pathname !== "/") return null;
  return url;
}

function isLocal(url: URL): boolean {
  return LOCAL_HOSTS.has(url.hostname) || url.hostname.endsWith(".localhost");
}

export function resolvePublicAppUrl(env: Env = process.env): string {
  const deployed =
    env.VERCEL_ENV === "production" || env.VERCEL_ENV === "preview" || env.APP_ENV?.trim().toLowerCase() === "production";
  if (deployed) {
    const configured = originOf(env.PUBLIC_APP_URL);
    return configured && configured.protocol === "https:" && !isLocal(configured) ? configured.origin : PRODUCTION_APP_URL;
  }
  const configured = originOf(env.PUBLIC_APP_URL) ?? originOf(env.NEXT_PUBLIC_SITE_URL);
  return configured ? configured.origin : LOCAL_APP_URL;
}
