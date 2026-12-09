"use client";

import { useTranslations } from "next-intl";
import { setDisplayCurrency, useDisplayCurrency, useStoreContext, type DisplayCurrency } from "./store-context";

/** Interruptor MXN/USD junto al idioma (D-04). Oculto si no hay tipo de cambio vigente. */
export function CurrencySwitcher() {
  const t = useTranslations("Store");
  const { mxnPerUsd } = useStoreContext();
  const current = useDisplayCurrency();
  if (!mxnPerUsd) return null;

  return (
    <div role="group" aria-label={t("currencyLabel")} className="inline-flex rounded-full border border-ocean-900/15 bg-white/60 p-0.5 text-xs font-semibold tracking-wide">
      {(["MXN", "USD"] as DisplayCurrency[]).map((currency) => (
        <button
          key={currency}
          type="button"
          aria-pressed={current === currency}
          onClick={() => setDisplayCurrency(currency)}
          className={`rounded-full px-2.5 py-1 transition-colors ${current === currency ? "bg-ocean-900 text-shell-50" : "text-ocean-900/70 hover:text-ocean-950"}`}
        >
          {currency}
        </button>
      ))}
    </div>
  );
}
