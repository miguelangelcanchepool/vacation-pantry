"use client";

import { useTranslations } from "next-intl";
import { MAX_QUANTITY } from "@/lib/cart/store";

type QuantityStepperProps = {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  /** Máximo por línea (99 o el máximo por pedido del producto). */
  max?: number;
  size?: "sm" | "md";
  label?: string;
};

export function QuantityStepper({ value, onChange, min = 1, max = MAX_QUANTITY, size = "md", label }: QuantityStepperProps) {
  const t = useTranslations("Store");
  const button =
    size === "sm"
      ? "size-8 text-base"
      : "size-10 text-lg";

  return (
    <div
      role="group"
      aria-label={label ?? t("quantity")}
      className="inline-flex shrink-0 items-center justify-between self-start rounded-full border border-ocean-900/15 bg-white"
    >
      <button
        type="button"
        onClick={() => onChange(Math.max(min, value - 1))}
        disabled={value <= min}
        aria-label={t("decrease")}
        className={`${button} grid place-items-center rounded-full text-ocean-900 transition-colors hover:bg-shell-100 disabled:opacity-30`}
      >
        −
      </button>
      <output aria-live="polite" className="min-w-8 text-center text-sm font-semibold tabular-nums">
        {value}
      </output>
      <button
        type="button"
        onClick={() => onChange(Math.min(max, value + 1))}
        disabled={value >= max}
        aria-label={t("increase")}
        className={`${button} grid place-items-center rounded-full text-ocean-900 transition-colors hover:bg-shell-100 disabled:opacity-30`}
      >
        +
      </button>
    </div>
  );
}
