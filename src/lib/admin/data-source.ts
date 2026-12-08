/**
 * Fuente de datos del portal administrativo (variable ADMIN_DATA_SOURCE).
 *
 * | Entorno      | ADMIN_DATA_SOURCE      | Resultado                                  |
 * |--------------|------------------------|--------------------------------------------|
 * | desarrollo   | vacío o `demo`         | `demo`: datos ficticios en memoria         |
 * | desarrollo   | `supabase`             | `supabase`: Supabase Auth + MFA            |
 * | producción   | `supabase`             | `supabase`                                 |
 * | producción   | cualquier otro valor   | `null`: portal deshabilitado (404)         |
 *
 * La demostración NUNCA puede habilitarse fuera de `npm run dev`, aunque la
 * variable diga `demo`. Solo se lee en el servidor (proxy, layouts, acciones);
 * no lleva prefijo NEXT_PUBLIC_ y no llega al navegador.
 */
export type AdminDataSource = "demo" | "supabase";

export function getAdminDataSource(): AdminDataSource | null {
  const requested = process.env.ADMIN_DATA_SOURCE?.trim().toLowerCase();
  if (requested === "supabase") return "supabase";
  if (process.env.NODE_ENV === "development") return "demo";
  return null;
}
