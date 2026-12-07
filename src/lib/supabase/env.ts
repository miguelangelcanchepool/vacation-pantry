/**
 * Lectura de variables públicas de Supabase.
 * Etapa 0: no hay credenciales reales; estas funciones solo fallan con un
 * mensaje claro si alguien intenta usar Supabase antes de configurarlo.
 */
export function getSupabasePublicEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!url || !publishableKey) {
    throw new Error(
      "Supabase no está configurado: define NEXT_PUBLIC_SUPABASE_URL y " +
        "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY en .env.local (ver .env.example).",
    );
  }

  return { url, publishableKey };
}
