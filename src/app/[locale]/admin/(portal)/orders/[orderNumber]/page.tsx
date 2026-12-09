import { Suspense } from "react";
import { OrderDetailView } from "@/components/admin/modules/order-detail";
import { routing } from "@/i18n/routing";
import { DEMO_ORDER_NUMBERS } from "@/services/admin/_demo/seed";

/**
 * Detalle de un pedido. Se pre-generan los pedidos de la demostración; en modo
 * Supabase el número se resuelve al solicitarlo. El contenido se lee en el
 * cliente desde la capa de servicios.
 */
export function generateStaticParams() {
  return routing.locales.flatMap((locale) => DEMO_ORDER_NUMBERS.map((orderNumber) => ({ locale, orderNumber })));
}

export default function OrderDetailPage({ params }: PageProps<"/[locale]/admin/orders/[orderNumber]">) {
  return (
    <Suspense>
      {params.then(({ orderNumber }) => (
        <OrderDetailView orderNumber={decodeURIComponent(orderNumber)} />
      ))}
    </Suspense>
  );
}
