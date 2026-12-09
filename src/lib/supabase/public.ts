import "server-only";
import { createClient } from "@supabase/supabase-js";
import { getSupabasePublicEnv } from "./env";

/**
 * Cliente anónimo para la tienda pública: llave publicable, sin cookies ni
 * sesión. Solo puede leer lo que RLS permite al rol `anon` (catálogo visible,
 * vistas públicas). Se usa dentro de funciones con `"use cache"`, por eso no
 * depende de la solicitud.
 */
export function createSupabasePublicClient() {
  const { url, publishableKey } = getSupabasePublicEnv();
  return createClient(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
