"use client";

import { useLocale, useTranslations } from "next-intl";
import { formatMoney } from "@/lib/money";

/** Precio con la marca visible de "demostración". */
export function PriceTag({ cents, size = "md" }: { cents: number; size?: "md" | "lg" }) {
  const t = useTranslations("Store");
  const locale = useLocale();

  return (
    <span className="inline-flex items-baseline gap-2">
      <span
        className={`font-semibold tabular-nums text-ocean-950 ${size === "lg" ? "text-2xl" : "text-base"}`}
      >
        {formatMoney(cents, locale)}
      </span>
      <span className="rounded bg-mango-400/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-ocean-900/70">
        {t("demoPrice")}
      </span>
    </span>
  );
}
