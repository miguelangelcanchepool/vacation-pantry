import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getSupabasePublicEnv } from "./env";

/**
 * Cliente de Supabase para Server Components, Server Actions y Route Handlers.
 * Actúa con la sesión del usuario (cookies) y respeta RLS.
 * Aún no se usa en ninguna página (Etapa 0).
 *
 * El cliente con llave secreta (service role) NO se crea todavía; se agregará
 * en `admin.ts` solo cuando un webhook o tarea del servidor lo necesite.
 */
export async function createSupabaseServerClient() {
  const { url, publishableKey } = getSupabasePublicEnv();
  const cookieStore = await cookies();

  return createServerClient(url, publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Llamado desde un Server Component: las cookies se refrescarán
          // en el proxy cuando se agregue el manejo de sesión.
        }
      },
    },
  });
}
