"use client";

import { useTranslations } from "next-intl";
import { usePrice, useStoreContext } from "./store-context";

/**
 * Precio final al público (IVA incluido cuando aplica, D-15). Muestra el precio
 * anterior tachado si existe y, en la demostración, la marca "precio demo".
 */
export function PriceTag({ cents, compareAtCents = null, size = "md" }: { cents: number; compareAtCents?: number | null; size?: "md" | "lg" }) {
  const t = useTranslations("Store");
  const { demo } = useStoreContext();
  const format = usePrice();
  const price = format(cents);
  const before = compareAtCents && compareAtCents > cents ? format(compareAtCents).text : null;

  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-2 gap-y-1">
      <span className={`font-semibold tabular-nums text-ocean-950 ${size === "lg" ? "text-2xl" : "text-base"}`}>{price.text}</span>
      {before && (
        <span className="text-xs tabular-nums text-ocean-900/50 line-through">
          <span className="sr-only">{t("previousPrice")} </span>
          {before}
        </span>
      )}
      {demo ? (
        <span className="rounded bg-mango-400/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-ocean-900/70">{t("demoPrice")}</span>
      ) : (
        size === "lg" && <span className="text-xs text-ocean-900/55">{price.approx ? t("approxUsd") : t("vatIncluded")}</span>
      )}
    </span>
  );
}

