"use client";

import { createContext, useContext, useSyncExternalStore, type ReactNode } from "react";
import { useLocale } from "next-intl";
import { approxUsdCents } from "@/lib/business-rules/currency";
import { formatMoney } from "@/lib/money";

/**
 * Contexto de la tienda: modo demostración y tipo de cambio vigente.
 * Moneda de visualización (D-04): interruptor global MXN/USD; se cobra
 * siempre en MXN y USD es aproximado (V2 6.6). La preferencia vive en el
 * navegador (localStorage), sin datos personales.
 */
type StoreContextValue = {
  demo: boolean;
  mxnPerUsd: number | null;
  /** Tarifa fija de entrega vigente (centavos MXN), o `null` si no se conoce. */
  deliveryFeeCents: number | null;
};

const StoreContext = createContext<StoreContextValue>({ demo: false, mxnPerUsd: null, deliveryFeeCents: null });

export function StoreProvider({ demo, mxnPerUsd, deliveryFeeCents, children }: StoreContextValue & { children: ReactNode }) {
  return <StoreContext.Provider value={{ demo, mxnPerUsd, deliveryFeeCents }}>{children}</StoreContext.Provider>;
}

export const useStoreContext = () => useContext(StoreContext);

export type DisplayCurrency = "MXN" | "USD";
const CURRENCY_KEY = "vp-currency";
const listeners = new Set<() => void>();

function readCurrency(): DisplayCurrency {
  try {
    return window.localStorage.getItem(CURRENCY_KEY) === "USD" ? "USD" : "MXN";
  } catch {
    return "MXN";
  }
}

export function setDisplayCurrency(currency: DisplayCurrency) {
  try {
    window.localStorage.setItem(CURRENCY_KEY, currency);
  } catch {
    // Sin almacenamiento: la preferencia no se conserva.
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Moneda elegida; USD solo si hay tipo de cambio vigente. */
export function useDisplayCurrency(): DisplayCurrency {
  const { mxnPerUsd } = useStoreContext();
  const chosen = useSyncExternalStore(subscribe, readCurrency, () => "MXN" as const);
  return chosen === "USD" && mxnPerUsd ? "USD" : "MXN";
}

/** Formatea un importe en centavos MXN en la moneda elegida. `approx` = conversión a USD. */
export function usePrice() {
  const locale = useLocale();
  const currency = useDisplayCurrency();
  const { mxnPerUsd } = useStoreContext();
  return (mxnCents: number) =>
    currency === "USD" && mxnPerUsd
      ? { text: `≈ ${formatMoney(approxUsdCents(mxnCents, mxnPerUsd), locale, "USD")}`, approx: true }
      : { text: formatMoney(mxnCents, locale), approx: false };
}
