"use server";

/**
 * Datos públicos de los productos del carrito. El carrito del navegador solo
 * guarda ids y cantidades; nombres, fotos y precios se leen del catálogo
 * visible (mismo caché que la tienda). El precio definitivo lo calcula la base
 * al crear el pedido.
 */
import { getProductsByIds } from "@/lib/catalog/repository";
import type { Product } from "@/lib/catalog/types";

const MAX_LINES = 60;
const ID_PATTERN = /^[a-z0-9-]{1,64}$/i;

export async function getCartProducts(ids: string[]): Promise<Product[]> {
  if (!Array.isArray(ids)) return [];
  const clean = [...new Set(ids.filter((id) => typeof id === "string" && ID_PATTERN.test(id)))].slice(0, MAX_LINES);
  if (clean.length === 0) return [];
  return getProductsByIds(clean);
}
