"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { maxQuantityFor, useCart } from "@/components/cart/use-cart";
import { Link } from "@/i18n/navigation";
import { addToCart } from "@/lib/cart/store";
import type { Product } from "@/lib/catalog/types";
import { QuantityStepper } from "./quantity-stepper";

type AddToCartProps = {
  product: Pick<Product, "id" | "availability" | "maxPerOrder">;
  layout?: "card" | "detail";
};

/** Selector de cantidad + botón "Agregar". Indica si el producto ya está en la despensa. */
export function AddToCart({ product, layout = "card" }: AddToCartProps) {
  const t = useTranslations("Store");
  const cart = useCart();
  const [quantity, setQuantity] = useState(1);
  const [added, setAdded] = useState(false);

  useEffect(() => {
    if (!added) return;
    const timer = setTimeout(() => setAdded(false), 2000);
    return () => clearTimeout(timer);
  }, [added]);

  const inCart = cart?.lines.find((l) => l.itemId === product.id)?.quantity ?? 0;
  const limit = maxQuantityFor(product);
  const room = Math.max(0, limit - inCart);
  const isDetail = layout === "detail";

  if (product.availability !== "available") {
    return (
      <p className={`rounded-full bg-shell-100 text-center font-semibold text-ocean-900/60 ${isDetail ? "px-8 py-3 text-sm" : "px-3 py-2 text-xs"}`}>
        {t("unavailable")}
      </p>
    );
  }

  function handleAdd() {
    addToCart(product.id, quantity, limit);
    setAdded(true);
    setQuantity(1);
  }

  return (
    <div className={isDetail ? "space-y-4" : "space-y-2"}>
      <div
        className={
          isDetail
            ? "flex flex-wrap items-center gap-3"
            : // En tarjetas angostas (2 columnas en móvil) se apilan.
              "flex flex-col gap-2 sm:flex-row sm:items-center"
        }
      >
        <QuantityStepper value={Math.min(quantity, Math.max(1, room))} onChange={setQuantity} max={Math.max(1, room)} size={isDetail ? "md" : "sm"} />
        <button
          type="button"
          onClick={handleAdd}
          disabled={room === 0}
          className={`inline-flex items-center justify-center gap-1.5 rounded-full font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
            added ? "bg-palm-700 text-shell-50" : "bg-ocean-900 text-shell-50 hover:bg-ocean-800"
          } ${isDetail ? "flex-1 px-8 py-3 text-sm sm:flex-none" : "w-full px-3 py-2 text-xs sm:w-auto sm:flex-1"}`}
        >
          {added ? (
            t("added")
          ) : (
            <>
              <svg viewBox="0 0 20 20" aria-hidden="true" className="size-3.5">
                <path d="M10 4v12M4 10h12" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
              </svg>
              {t("addToCart")}
            </>
          )}
        </button>
      </div>
      <p aria-live="polite" className="min-h-4 text-xs leading-snug text-ocean-900/70">
        {inCart > 0 && (
          <Link href="/carrito" className="inline-flex items-center gap-1.5 font-medium text-lagoon-600 hover:underline">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-lagoon-500" />
            {room === 0 ? t("maxReached", { count: inCart }) : t("inPantry", { count: inCart })}
          </Link>
        )}
      </p>
    </div>
  );
}
