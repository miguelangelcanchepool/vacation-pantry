"use client";

import { useEffect, useSyncExternalStore } from "react";
import { getCartProducts } from "@/lib/cart/actions";
import type { Product } from "@/lib/catalog/types";
import { getServerSnapshot, getSnapshot, subscribe, type CartLine } from "@/lib/cart/store";

export type ResolvedLine = CartLine & {
  product: Product;
  lineTotalCents: number;
};

/** Carrito actual. `null` mientras se hidrata en el navegador. */
export function useCart() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

export function useCartCount(): number | null {
  const cart = useCart();
  return cart ? cart.lines.reduce((sum, l) => sum + l.quantity, 0) : null;
}

// ── Productos del carrito (leídos del catálogo público en el servidor) ─────
// `null` = el producto ya no está visible en la tienda.
const productCache = new Map<string, Product | null>();
const inFlight = new Set<string>();
const productListeners = new Set<() => void>();
let productVersion = 0;

function notifyProducts() {
  productVersion += 1;
  productListeners.forEach((listener) => listener());
}

function subscribeProducts(listener: () => void) {
  productListeners.add(listener);
  return () => productListeners.delete(listener);
}

async function loadProducts(ids: string[]) {
  const missing = ids.filter((id) => !productCache.has(id) && !inFlight.has(id));
  if (missing.length === 0) return;
  missing.forEach((id) => inFlight.add(id));
  try {
    const products = await getCartProducts(missing);
    for (const id of missing) productCache.set(id, products.find((product) => product.id === id) ?? null);
  } catch {
    // Sin conexión: se reintenta en el siguiente cambio del carrito.
  } finally {
    missing.forEach((id) => inFlight.delete(id));
    notifyProducts();
  }
}

/** Vuelve a leer precios y disponibilidad (antes de confirmar el pedido). */
export function refreshCartProducts(ids: string[]) {
  ids.forEach((id) => productCache.delete(id));
  return loadProducts(ids);
}

export type CartState = {
  /** Líneas con producto visible y disponible o no disponible. */
  lines: ResolvedLine[];
  /** Ids del carrito que ya no están en la tienda. */
  missing: string[];
  /** Todavía hay productos por consultar. */
  loading: boolean;
};

/** Líneas del carrito con los datos del catálogo. `null` mientras se hidrata. */
export function useResolvedCart(): CartState | null {
  const cart = useCart();
  useSyncExternalStore(subscribeProducts, () => productVersion, () => 0);
  const key = cart?.lines.map((line) => line.itemId).join(",") ?? "";

  useEffect(() => {
    if (key) void loadProducts(key.split(","));
  }, [key]);

  if (!cart) return null;
  const lines: ResolvedLine[] = [];
  const missing: string[] = [];
  let loading = false;
  for (const line of cart.lines) {
    if (!productCache.has(line.itemId)) {
      loading = true;
      continue;
    }
    const product = productCache.get(line.itemId);
    if (!product) missing.push(line.itemId);
    else lines.push({ ...line, product, lineTotalCents: product.priceCents * line.quantity });
  }
  return { lines, missing, loading };
}

/** Solo cuentan para el total los productos disponibles. */
export const purchasableLines = (lines: ResolvedLine[]) => lines.filter((line) => line.product.availability === "available");

export const subtotalCents = (lines: ResolvedLine[]) =>
  purchasableLines(lines).reduce((sum, l) => sum + l.lineTotalCents, 0);

export const itemCount = (lines: ResolvedLine[]) => lines.reduce((sum, l) => sum + l.quantity, 0);

/** Límite por línea: 99 y el máximo por pedido del producto (V2 6.2.4). */
export const maxQuantityFor = (product: Pick<Product, "maxPerOrder">) => Math.min(99, product.maxPerOrder ?? 99);
