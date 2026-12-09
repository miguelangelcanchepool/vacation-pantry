import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getLocale, getTranslations } from "next-intl/server";
import { OrderTracking } from "@/components/orders/order-tracking";
import { getTransferInstructions } from "@/lib/checkout/server";
import { getCustomerOrder } from "@/lib/orders/customer";
import { expireOverdueOrders, isOverdueUnpaid } from "@/lib/orders/expiry";
import { isStoreDemo } from "@/lib/store/data-source";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Tracking");
  // Enlace privado: nunca se indexa ni se comparte el token con terceros.
  return { title: `${t("title")} · Vacation Pantry`, robots: { index: false, follow: false }, referrer: "no-referrer" };
}

async function TrackingContent({
  params,
  searchParams,
}: {
  params: PageProps<"/[locale]/pedido/[number]">["params"];
  searchParams: PageProps<"/[locale]/pedido/[number]">["searchParams"];
}) {
  const [{ number }, query, locale] = await Promise.all([params, searchParams, getLocale()]);
  const token = typeof query.t === "string" ? query.t : "";
  const orderNumber = decodeURIComponent(number);
  let order = await getCustomerOrder(orderNumber, token);
  if (!order) notFound();
  // Plazo vencido: se vence antes de mostrarlo para no dar instrucciones de
  // pago de un pedido que ya no se puede pagar (Vercel Hobby, V2 7.5).
  if (isOverdueUnpaid(order)) {
    await expireOverdueOrders();
    order = (await getCustomerOrder(orderNumber, token)) ?? order;
  }
  const transfer =
    order.payment?.providerCode === "bank_transfer" && order.status === "pending_payment"
      ? await getTransferInstructions(locale === "en" ? "en" : "es")
      : null;
  return <OrderTracking order={order} token={token} transfer={transfer} />;
}

/** Página del pedido para el cliente invitado: /pedido/VP-000123?t=… (V2 7.2.5). */
export default function OrderTrackingPage({ params, searchParams }: PageProps<"/[locale]/pedido/[number]">) {
  if (isStoreDemo()) notFound();
  return (
    <div className="mx-auto max-w-5xl px-5 py-10 sm:px-8 sm:py-14">
      <Suspense fallback={<div aria-busy="true" className="h-96 animate-pulse rounded-3xl bg-white/70" />}>
        <TrackingContent params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
