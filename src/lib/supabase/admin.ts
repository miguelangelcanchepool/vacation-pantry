import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readSupabasePublicEnv } from "./env";

/**
 * Cliente con la llave SECRETA de Supabase (rol de servicio, ignora RLS).
 * Solo servidor (V2 11 y 17.2): creación de pedidos, enlace privado del
 * cliente, webhooks de pagos y tareas programadas. Nunca se usa para las
 * consultas normales del portal (esas usan la sesión del administrador).
 *
 * Las funciones de base de datos que llama (`public.store_*`) solo tienen
 * permiso de ejecución para service_role.
 */
export function readSupabaseSecretKey(): string | null {
  const key = process.env.SUPABASE_SECRET_KEY?.trim();
  return key ? key : null;
}

export function isSecretClientConfigured(): boolean {
  return readSupabaseSecretKey() !== null && readSupabasePublicEnv() !== null;
}

/** Devuelve `null` si falta la llave secreta o la URL (no lanza error). */
export function createSupabaseSecretClient(): SupabaseClient | null {
  const env = readSupabasePublicEnv();
  const key = readSupabaseSecretKey();
  if (!env || !key) return null;
  return createClient(env.url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
