import { createBrowserClient } from "@supabase/ssr";
import { getSupabasePublicEnv } from "./env";

/**
 * Cliente de Supabase para Client Components (navegador).
 * Usa solo la llave publicable; los permisos los impone RLS en la base de datos.
 * Aún no se usa en ninguna página (Etapa 0).
 */
export function createSupabaseBrowserClient() {
  const { url, publishableKey } = getSupabasePublicEnv();
  return createBrowserClient(url, publishableKey);
}
