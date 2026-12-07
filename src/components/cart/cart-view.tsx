"use client";

import Image from "next/image";
import { useLocale, useTranslations } from "next-intl";
import { QuantityStepper } from "@/components/store/quantity-stepper";
import { productHref } from "@/components/store/product-card";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { removeLine, setLineQuantity } from "@/lib/cart/store";
import { formatMoney } from "@/lib/money";
import { itemCount, resolveLines, subtotalCents, useCart } from "./use-cart";

/** Resumen de la despensa: productos, cantidades, precios y total de demostración. */
export function CartView() {
  const t = useTranslations("Cart");
  const locale = useLocale() as Locale;
  const cart = useCart();

  if (!cart) {
    return <div aria-busy="true" className="h-64 animate-pulse rounded-3xl bg-white/70" />;
  }

  const lines = resolveLines(cart.lines);

  if (lines.length === 0) {
    return (
      <div className="rounded-3xl bg-white p-10 text-center ring-1 ring-ocean-900/10 sm:p-16">
        <p className="font-display text-2xl font-medium">{t("emptyTitle")}</p>
        <p className="mt-2 text-sm text-ocean-900/65">{t("emptyText")}</p>
        <Link
          href="/tienda"
          className="mt-8 inline-block rounded-full bg-ocean-900 px-6 py-3 text-sm font-semibold text-shell-50 hover:bg-ocean-800"
        >
          {t("goShop")}
        </Link>
      </div>
    );
  }

  const subtotal = subtotalCents(lines);
  const money = (cents: number) => formatMoney(cents, locale);

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px] lg:gap-10">
      <section aria-labelledby="pantry-items">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="pantry-items" className="font-display text-2xl font-medium tracking-tight">
            {t("itemsTitle", { count: itemCount(lines) })}
          </h2>
          <Link href="/tienda" className="text-sm font-semibold text-lagoon-600 underline-offset-4 hover:underline">
            {t("keepShopping")}
          </Link>
        </div>

        <ul className="mt-4 divide-y divide-ocean-900/10 rounded-3xl bg-white px-4 ring-1 ring-ocean-900/10 sm:px-6">
          {lines.map((line) => {
            const name = line.product.name[locale];
            return (
              <li key={line.itemId} className="flex gap-4 py-5">
                <Link
                  href={productHref(line.product)}
                  tabIndex={-1}
                  aria-hidden="true"
                  className="relative size-20 shrink-0 overflow-hidden rounded-xl bg-shell-100 sm:size-24"
                >
                  <Image src={line.product.image} alt="" fill sizes="96px" className="object-cover" />
                </Link>
                <div className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <Link href={productHref(line.product)} className="font-semibold leading-snug text-ocean-950 hover:text-lagoon-600">
                      {name}
                    </Link>
                    <p className="mt-0.5 text-xs text-ocean-900/60">
                      {line.product.unit[locale]} · {money(line.product.priceCents)} {t("each")}
                    </p>
                  </div>
                  <div className="flex items-center justify-between gap-4 sm:flex-col sm:items-end">
                    <QuantityStepper
                      value={line.quantity}
                      onChange={(q) => setLineQuantity(line.itemId, q)}
                      size="sm"
                      label={t("quantityFor", { name })}
                    />
                    <div className="text-right">
                      <p className="font-semibold tabular-nums">{money(line.lineTotalCents)}</p>
                      <button
                        type="button"
                        onClick={() => removeLine(line.itemId)}
                        className="mt-1 text-xs font-medium text-ocean-900/60 underline-offset-2 hover:text-ocean-950 hover:underline"
                        aria-label={t("removeItem", { name })}
                      >
                        {t("remove")}
                      </button>
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <aside aria-label={t("summary")} className="lg:pt-12">
        <div className="rounded-3xl bg-white p-6 ring-1 ring-ocean-900/10 lg:sticky lg:top-24">
          <h2 className="font-display text-xl font-medium">{t("summary")}</h2>
          <dl className="mt-4 space-y-3 text-sm">
            <div className="flex justify-between">
              <dt className="text-ocean-900/70">{t("subtotal")}</dt>
              <dd className="font-medium tabular-nums">{money(subtotal)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-ocean-900/70">{t("delivery")}</dt>
              <dd className="text-right text-ocean-900/60">{t("deliveryPending")}</dd>
            </div>
            <div className="flex justify-between border-t border-ocean-900/10 pt-3 text-base">
              <dt className="font-semibold">{t("demoTotal")}</dt>
              <dd className="font-semibold tabular-nums">{money(subtotal)}</dd>
            </div>
          </dl>
          <p className="mt-3 text-xs leading-relaxed text-ocean-900/55">{t("demoNote")}</p>
          <Link
            href="/checkout"
            className="mt-5 block rounded-full bg-ocean-900 px-6 py-3.5 text-center text-sm font-semibold text-shell-50 transition-colors hover:bg-ocean-800"
          >
            {t("checkout")}
          </Link>
        </div>
      </aside>
    </div>
  );
}
