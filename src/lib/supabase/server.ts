import "server-only";
import { createServerClient } from "@supabase/ssr";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { getSupabasePublicEnv } from "./env";

/**
 * Cliente de Supabase para Server Components, Server Actions y Route Handlers.
 * Actúa con la sesión del usuario (cookies) y respeta RLS. Usa solo la llave
 * publicable: nunca la llave secreta (service role).
 */
export async function createSupabaseServerClient() {
  const { url, publishableKey } = getSupabasePublicEnv();
  const cookieStore = await cookies();
  // El cliente de Auth lee la hora (Date.now) al validar la sesión. io() indica
  // a Next que lo que sigue depende de la solicitud: durante el prerenderizado
  // se suspende y la lectura nunca queda en el contenido estático.
  await io();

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
          // Llamado desde un Server Component: no puede escribir cookies.
          // La sesión se renueva en src/proxy.ts antes de cada página.
        }
      },
    },
  });
}
