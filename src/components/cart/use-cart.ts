"use client";

import { useSyncExternalStore } from "react";
import { getProductById } from "@/lib/catalog/repository";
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

/** Líneas con datos del catálogo (se omiten productos que ya no existan). */
export function resolveLines(lines: CartLine[]): ResolvedLine[] {
  return lines.flatMap((line) => {
    const product = getProductById(line.itemId);
    return product ? [{ ...line, product, lineTotalCents: product.priceCents * line.quantity }] : [];
  });
}

export const subtotalCents = (lines: ResolvedLine[]) =>
  lines.reduce((sum, l) => sum + l.lineTotalCents, 0);

export const itemCount = (lines: ResolvedLine[]) => lines.reduce((sum, l) => sum + l.quantity, 0);
