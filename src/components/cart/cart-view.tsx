"use client";

import { useLocale, useTranslations } from "next-intl";
import { productHref } from "@/components/store/product-card";
import { ProductPhoto } from "@/components/store/product-photo";
import { QuantityStepper } from "@/components/store/quantity-stepper";
import { usePrice, useStoreContext } from "@/components/store/store-context";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { removeLine, setLineQuantity } from "@/lib/cart/store";
import { itemCount, maxQuantityFor, purchasableLines, subtotalCents, useResolvedCart } from "./use-cart";

/**
 * Resumen de la despensa: productos, cantidades, precios y total estimado
 * (subtotal + tarifa de entrega vigente). El total definitivo lo calcula la
 * base de datos al confirmar el pedido.
 */
export function CartView() {
  const t = useTranslations("Cart");
  const locale = useLocale() as Locale;
  const cart = useResolvedCart();
  const price = usePrice();
  const { demo, deliveryFeeCents } = useStoreContext();

  if (!cart || (cart.loading && cart.lines.length === 0)) {
    return <div aria-busy="true" className="h-64 animate-pulse rounded-3xl bg-white/70" />;
  }

  const { lines, missing } = cart;

  if (lines.length === 0) {
    return (
      <div className="rounded-3xl bg-white p-10 text-center ring-1 ring-ocean-900/10 sm:p-16">
        <p className="font-display text-2xl font-medium">{t("emptyTitle")}</p>
        <p className="mt-2 text-sm text-ocean-900/65">{missing.length > 0 ? t("missingAll") : t("emptyText")}</p>
        {missing.length > 0 && (
          <button type="button" onClick={() => missing.forEach(removeLine)} className="mt-4 text-sm font-semibold text-lagoon-600 underline">
            {t("clearMissing")}
          </button>
        )}
        <div className="mt-8">
          <Link href="/tienda" className="inline-block rounded-full bg-ocean-900 px-6 py-3 text-sm font-semibold text-shell-50 hover:bg-ocean-800">
            {t("goShop")}
          </Link>
        </div>
      </div>
    );
  }

  const subtotal = subtotalCents(lines);
  const hasUnavailable = lines.some((line) => line.product.availability !== "available");
  const canCheckout = purchasableLines(lines).length > 0 && !hasUnavailable && missing.length === 0;
  const money = (cents: number) => price(cents).text;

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

        {missing.length > 0 && (
          <div role="alert" className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-mango-400/20 px-4 py-3 text-sm">
            <span>{t("missingSome", { count: missing.length })}</span>
            <button type="button" onClick={() => missing.forEach(removeLine)} className="font-semibold underline">
              {t("clearMissing")}
            </button>
          </div>
        )}

        <ul className="mt-4 divide-y divide-ocean-900/10 rounded-3xl bg-white px-4 ring-1 ring-ocean-900/10 sm:px-6">
          {lines.map((line) => {
            const name = line.product.name[locale];
            const unavailable = line.product.availability !== "available";
            return (
              <li key={line.itemId} className="flex gap-4 py-5">
                <Link
                  href={productHref(line.product)}
                  tabIndex={-1}
                  aria-hidden="true"
                  className="relative size-20 shrink-0 overflow-hidden rounded-xl bg-shell-100 sm:size-24"
                >
                  <ProductPhoto src={line.product.image} alt="" fallbackLabel={name} sizes="96px" />
                </Link>
                <div className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <Link href={productHref(line.product)} className="font-semibold leading-snug text-ocean-950 hover:text-lagoon-600">
                      {name}
                    </Link>
                    <p className="mt-0.5 text-xs text-ocean-900/60">
                      {line.product.unit[locale]} · {money(line.product.priceCents)} {t("each")}
                    </p>
                    {unavailable && <p className="mt-1 text-xs font-semibold text-coral-600">{t("unavailableLine")}</p>}
                  </div>
                  <div className="flex items-center justify-between gap-4 sm:flex-col sm:items-end">
                    {!unavailable && (
                      <QuantityStepper
                        value={line.quantity}
                        onChange={(q) => setLineQuantity(line.itemId, q)}
                        max={maxQuantityFor(line.product)}
                        size="sm"
                        label={t("quantityFor", { name })}
                      />
                    )}
                    <div className="text-right">
                      <p className={`font-semibold tabular-nums ${unavailable ? "text-ocean-900/40 line-through" : ""}`}>{money(line.lineTotalCents)}</p>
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
              <dd className="text-right text-ocean-900/60">{deliveryFeeCents === null ? t("deliveryPending") : money(deliveryFeeCents)}</dd>
            </div>
            <div className="flex justify-between border-t border-ocean-900/10 pt-3 text-base">
              <dt className="font-semibold">{demo ? t("demoTotal") : t("estimatedTotal")}</dt>
              <dd className="font-semibold tabular-nums">{money(subtotal + (deliveryFeeCents ?? 0))}</dd>
            </div>
          </dl>
          <p className="mt-3 text-xs leading-relaxed text-ocean-900/55">{demo ? t("demoNote") : t("totalNote")}</p>
          {canCheckout ? (
            <Link
              href="/checkout"
              className="mt-5 block rounded-full bg-ocean-900 px-6 py-3.5 text-center text-sm font-semibold text-shell-50 transition-colors hover:bg-ocean-800"
            >
              {t("checkout")}
            </Link>
          ) : (
            <p className="mt-5 rounded-2xl bg-shell-100 px-4 py-3 text-center text-xs font-medium text-ocean-900/70">{t("fixBeforeCheckout")}</p>
          )}
        </div>
      </aside>
    </div>
  );
}
