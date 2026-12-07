/**
 * Acceso al catálogo.
 *
 * Hoy lee los datos locales de demostración. Cuando se conecte Supabase,
 * solo cambia la implementación de estas funciones (consultas a las vistas
 * públicas del catálogo); las páginas y componentes no cambian. Por eso las
 * funciones de lectura ya son asíncronas.
 */
import { demoCategories, demoProducts } from "./demo-data";
import type { Category, CategoryId, Highlight, Product } from "./types";

export async function listCategories(): Promise<Category[]> {
  return demoCategories;
}

export async function listProducts(): Promise<Product[]> {
  return demoProducts;
}

export async function listHighlighted(highlight: Highlight, limit = 8): Promise<Product[]> {
  return demoProducts.filter((p) => p.highlights.includes(highlight)).slice(0, limit);
}

export async function getProductBySlug(slug: string): Promise<Product | undefined> {
  return demoProducts.find((p) => p.slug === slug);
}

export async function listProductSlugs(): Promise<string[]> {
  return demoProducts.map((p) => p.slug);
}

export async function listRelatedProducts(product: Product, limit = 4): Promise<Product[]> {
  return demoProducts
    .filter((p) => p.categoryId === product.categoryId && p.id !== product.id)
    .slice(0, limit);
}

export function isCategoryId(value: string | null | undefined): value is CategoryId {
  return demoCategories.some((c) => c.id === value);
}

// ── Búsqueda síncrona para el carrito (componente de cliente) ─────────────
// En producción el carrito se validará contra el servidor al crear el
// pedido; aquí solo se usa para mostrar nombres, fotos y precios de demo.

const productsById = new Map(demoProducts.map((p) => [p.id, p]));

export function getProductById(id: string): Product | undefined {
  return productsById.get(id);
}
