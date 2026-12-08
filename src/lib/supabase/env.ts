/**
 * Lectura de variables públicas de Supabase (URL y llave publicable).
 * Nunca lee la llave secreta: esa solo existirá en un módulo de servidor.
 */
export type SupabasePublicEnv = { url: string; publishableKey: string };

/** Devuelve las variables o `null` si falta alguna (no lanza error). */
export function readSupabasePublicEnv(): SupabasePublicEnv | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!url || !publishableKey) return null;
  return { url, publishableKey };
}

/** Igual que `readSupabasePublicEnv`, pero falla con un mensaje claro. */
export function getSupabasePublicEnv(): SupabasePublicEnv {
  const env = readSupabasePublicEnv();
  if (!env) {
    throw new Error(
      "Supabase no está configurado: define NEXT_PUBLIC_SUPABASE_URL y " +
        "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY en .env.local (ver .env.example).",
    );
  }
  return env;
}
