import { createServerClient } from "@supabase/ssr";
import type { NextRequest, NextResponse } from "next/server";
import type { SupabasePublicEnv } from "./env";

type CookieToSet = { name: string; value: string; options: Parameters<NextResponse["cookies"]["set"]>[2] };

/**
 * Renovación de la sesión de Supabase en el proxy (patrón de @supabase/ssr).
 *
 * 1. `getClaims()` valida el JWT de la cookie (firma y vencimiento) y, si el
 *    token de acceso venció, lo renueva con el refresh token.
 * 2. Las cookies renovadas se copian a la PETICIÓN (para que las páginas de
 *    esta misma solicitud lean la sesión nueva) y se devuelven para escribirlas
 *    en la RESPUESTA (para el navegador).
 *
 * Es solo una comprobación optimista: la autorización real se repite en el
 * servidor (src/lib/admin/session.ts) y en RLS.
 */
export async function refreshSupabaseSession(request: NextRequest, env: SupabasePublicEnv) {
  const cookiesToSet: CookieToSet[] = [];
  let cacheHeaders: Record<string, string> = {};

  const supabase = createServerClient(env.url, env.publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(list, headers) {
        for (const { name, value } of list) request.cookies.set(name, value);
        cookiesToSet.push(...list);
        cacheHeaders = headers;
      },
    },
  });

  let userId: string | null = null;
  try {
    const { data } = await supabase.auth.getClaims();
    userId = typeof data?.claims?.sub === "string" ? data.claims.sub : null;
  } catch {
    // Supabase no disponible: se trata como sesión ausente.
    userId = null;
  }

  return {
    userId,
    /** Escribe en la respuesta las cookies renovadas y los encabezados anti-caché. */
    apply(response: NextResponse) {
      for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
      for (const [key, value] of Object.entries(cacheHeaders)) response.headers.set(key, value);
      return response;
    },
  };
}
