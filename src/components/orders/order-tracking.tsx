import { getLocale, getTranslations } from "next-intl/server";
import { ProductPhoto } from "@/components/store/product-photo";
import { catalogImageUrl } from "@/lib/catalog/image";
import type { TransferInstructions } from "@/lib/checkout/server";
import { formatMoney } from "@/lib/money";
import type { CustomerOrder } from "@/lib/orders/customer-types";
import { CopyLinkButton, PayOnlineButton, SubstitutionResponse } from "./order-actions";

const STEPS = ["pending_payment", "payment_confirmed", "preparing", "ready_for_delivery", "out_for_delivery", "delivered"] as const;

/**
 * Vista del pedido para el cliente (enlace privado). Solo muestra los campos
 * que devuelve la base para el cliente; nunca datos internos.
 */
export async function OrderTracking({
  order,
  token,
  transfer,
}: {
  order: CustomerOrder;
  token: string;
  transfer: TransferInstructions | null;
}) {
  const t = await getTranslations("Tracking");
  const locale = (await getLocale()) === "en" ? "en" : "es";
  const money = (cents: number) => formatMoney(cents, locale);
  const dateTime = (iso: string) =>
    new Intl.DateTimeFormat(locale === "es" ? "es-MX" : "en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Cancun" }).format(
      new Date(iso),
    );
  const dateOnly = (date: string) => {
    const text = new Intl.DateTimeFormat(locale === "es" ? "es-MX" : "en-US", { dateStyle: "full", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));
    // Solo la primera letra en mayúscula ("Lunes, 14 de diciembre de 2026").
    return text.charAt(0).toUpperCase() + text.slice(1);
  };
  const time = (iso: string) =>
    new Intl.DateTimeFormat(locale === "es" ? "es-MX" : "en-US", { timeStyle: "short", timeZone: "America/Cancun" }).format(new Date(iso));

  const pendingSubs = order.substitutions.filter((sub) => sub.status === "pending");
  const itemName = (id: string) => order.items.find((item) => item.id === id)?.name[locale] ?? "";
  const statusIndex = STEPS.indexOf(order.status === "awaiting_substitution_approval" ? "preparing" : (order.status as (typeof STEPS)[number]));
  const whatsappDigits = transfer?.whatsappNumber?.replace(/\D/g, "") ?? "";

  return (
    <div className="space-y-6">
      <header className="rounded-3xl bg-white p-6 ring-1 ring-ocean-900/10 sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-wider text-lagoon-600">{t("eyebrow")}</p>
        <div className="mt-2 flex flex-wrap items-baseline justify-between gap-3">
          <h1 className="font-display text-3xl font-medium tracking-tight">{order.orderNumber}</h1>
          <span className="rounded-full bg-shell-100 px-3 py-1 text-sm font-semibold">{t(`status.${order.status}`)}</span>
        </div>
        <p className="mt-2 text-sm text-ocean-900/65">
          {t("placedAt", { name: order.customerName, date: dateTime(order.placedAt) })}
        </p>
        {order.status !== "cancelled" && (
          <ol className="mt-6 grid grid-cols-3 gap-2 text-xs sm:grid-cols-6" aria-label={t("progress")}>
            {STEPS.map((step, index) => (
              <li
                key={step}
                className={`rounded-lg px-2 py-2 text-center ${index <= statusIndex ? "bg-lagoon-100 font-semibold text-ocean-950" : "bg-shell-100 text-ocean-900/50"}`}
              >
                {t(`step.${step}`)}
              </li>
            ))}
          </ol>
        )}
        <div className="mt-6 flex flex-wrap items-center gap-3 rounded-2xl bg-mango-400/15 px-4 py-3 text-sm">
          <span className="flex-1">{t("saveLink")}</span>
          <CopyLinkButton />
        </div>
      </header>

      {order.status === "pending_payment" && (
        <section className="rounded-3xl bg-white p-6 ring-1 ring-ocean-900/10 sm:p-8" aria-labelledby="payment-title">
          <h2 id="payment-title" className="font-display text-xl font-medium">
            {t("paymentTitle")}
          </h2>
          {order.paymentDueAt && <p className="mt-1 text-sm text-ocean-900/65">{t("payBefore", { date: dateTime(order.paymentDueAt) })}</p>}
          {order.payment?.providerCode === "bank_transfer" ? (
            <div className="mt-4 space-y-3 text-sm leading-relaxed">
              <p>{t("transferIntro", { total: money(order.totalCents), reference: order.orderNumber })}</p>
              {transfer?.text ? (
                <p className="whitespace-pre-line rounded-2xl bg-shell-100 p-4">{transfer.text}</p>
              ) : (
                <p className="rounded-2xl bg-shell-100 p-4 text-ocean-900/70">{t("transferPending")}</p>
              )}
              {order.payment.proofChannel === "whatsapp" && whatsappDigits ? (
                <a
                  href={`https://wa.me/${whatsappDigits}?text=${encodeURIComponent(t("whatsappMessage", { order: order.orderNumber }))}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block rounded-full bg-ocean-900 px-5 py-2.5 font-semibold text-shell-50 hover:bg-ocean-800"
                >
                  {t("sendProofWhatsapp")}
                </a>
              ) : (
                <p className="text-ocean-900/70">{t("sendProofEmail", { order: order.orderNumber })}</p>
              )}
            </div>
          ) : (
            <div className="mt-4 space-y-3 text-sm">
              {order.payment?.status === "rejected" && <p className="text-coral-600">{t("paymentRejected")}</p>}
              {order.payment?.status === "in_process" ? (
                <p>{t("paymentInProcess")}</p>
              ) : (
                <PayOnlineButton orderNumber={order.orderNumber} token={token} />
              )}
              <p className="text-xs text-ocean-900/55">{t("paymentConfirmNote")}</p>
            </div>
          )}
        </section>
      )}

      {pendingSubs.length > 0 && (
        <section className="rounded-3xl bg-white p-6 ring-2 ring-mango-400 sm:p-8" aria-labelledby="subs-title">
          <h2 id="subs-title" className="font-display text-xl font-medium">
            {t("substitutionsTitle")}
          </h2>
          <p className="mt-1 text-sm text-ocean-900/65">{t("substitutionsIntro")}</p>
          <ul className="mt-4 space-y-4">
            {pendingSubs.map((sub) => (
              <li key={sub.id} className="rounded-2xl bg-shell-100 p-4 text-sm">
                <p>
                  <span className="font-semibold">{t("missingItem")}</span> {itemName(sub.orderItemId)}
                </p>
                {sub.proposedQuantity ? (
                  <p className="mt-1">
                    <span className="font-semibold">{t("proposed")}</span> {sub.proposedQuantity} × {sub.proposedName[locale] ?? sub.proposedName.es}{" "}
                    {sub.proposedUnit[locale] ? `(${sub.proposedUnit[locale]})` : ""} · {money(sub.proposedUnitPriceCents ?? 0)}
                  </p>
                ) : (
                  <p className="mt-1">{t("proposedRemoval")}</p>
                )}
                <p className="mt-1 text-ocean-900/70">
                  {sub.priceDifferenceCents < 0 ? t("refundDifference", { amount: money(-sub.priceDifferenceCents) }) : t("samePrice")}
                </p>
                <p className="mt-1 text-xs text-ocean-900/55">{t("respondBefore", { date: dateTime(sub.expiresAt) })}</p>
                <SubstitutionResponse orderNumber={order.orderNumber} token={token} requestId={sub.id} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <section className="rounded-3xl bg-white p-6 ring-1 ring-ocean-900/10 sm:p-8" aria-labelledby="items-title">
          <h2 id="items-title" className="font-display text-xl font-medium">
            {t("itemsTitle")}
          </h2>
          <ul className="mt-4 divide-y divide-ocean-900/10">
            {order.items.map((item) => (
              <li key={item.id} className="flex items-center gap-4 py-3 text-sm">
                <div className="relative size-12 shrink-0 overflow-hidden rounded-lg bg-shell-100">
                  <ProductPhoto src={catalogImageUrl(item.imagePath)} alt="" fallbackLabel={item.name[locale]} sizes="48px" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className={item.status === "removed" || item.status === "substituted" ? "text-ocean-900/50 line-through" : "font-medium"}>
                    {item.quantity} × {item.name[locale]}
                  </p>
                  <p className="text-xs text-ocean-900/55">
                    {item.unit[locale] ?? ""}
                    {item.status !== "pending" && ` · ${t(`itemStatus.${item.status}`)}`}
                    {item.substitutesItemId && ` · ${t("replaces", { name: itemName(item.substitutesItemId) })}`}
                  </p>
                </div>
                <span className="tabular-nums">{money(item.lineTotalCents)}</span>
              </li>
            ))}
          </ul>
        </section>

        <aside className="space-y-6">
          <section className="rounded-3xl bg-white p-6 ring-1 ring-ocean-900/10" aria-labelledby="totals-title">
            <h2 id="totals-title" className="font-display text-xl font-medium">
              {t("totalsTitle")}
            </h2>
            <dl className="mt-4 space-y-2 text-sm">
              <Row label={t("subtotal")} value={money(order.itemsSubtotalCents)} />
              {order.discountCents > 0 && <Row label={t("discount", { code: order.couponCode ?? "" })} value={`−${money(order.discountCents)}`} />}
              <Row label={t("delivery")} value={money(order.deliveryFeeCents)} />
              <div className="flex justify-between border-t border-ocean-900/10 pt-2 text-base font-semibold">
                <dt>{t("total")}</dt>
                <dd className="tabular-nums">{money(order.totalCents)}</dd>
              </div>
              <p className="text-xs text-ocean-900/55">{t("vatIncluded", { amount: money(order.taxIvaCents) })}{order.taxIepsCents > 0 && ` · ${t("iepsIncluded", { amount: money(order.taxIepsCents) })}`}</p>
              {order.refundedCents > 0 && <Row label={t("refunded")} value={money(order.refundedCents)} />}
            </dl>
          </section>
          <section className="rounded-3xl bg-white p-6 text-sm ring-1 ring-ocean-900/10" aria-labelledby="delivery-title">
            <h2 id="delivery-title" className="font-display text-xl font-medium">
              {t("deliveryTitle")}
            </h2>
            <p className="mt-3 font-medium">{order.propertyName}</p>
            <p className="mt-1">{dateOnly(order.deliveryDate)}</p>
            <p className="text-ocean-900/65">
              {order.slotLabel[locale]} · {time(order.deliveryWindowStart)}–{time(order.deliveryWindowEnd)}
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-ocean-900/70">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}
