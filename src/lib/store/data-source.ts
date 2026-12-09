/**
 * Fuente de datos de la tienda pública (variable STORE_DATA_SOURCE).
 *
 * | Entorno      | STORE_DATA_SOURCE  | Resultado                                        |
 * |--------------|--------------------|--------------------------------------------------|
 * | desarrollo   | vacío o `demo`     | `demo`: catálogo ficticio; el checkout no crea pedidos |
 * | desarrollo   | `supabase`         | `supabase`: catálogo real y pedidos reales        |
 * | producción   | cualquier valor    | `supabase`: la demostración nunca se publica      |
 *
 * Solo se lee en el servidor (no lleva prefijo NEXT_PUBLIC_).
 */
export type StoreDataSource = "demo" | "supabase";

export function getStoreDataSource(): StoreDataSource {
  if (process.env.NODE_ENV !== "development") return "supabase";
  return process.env.STORE_DATA_SOURCE?.trim().toLowerCase() === "supabase" ? "supabase" : "demo";
}

export const isStoreDemo = () => getStoreDataSource() === "demo";
