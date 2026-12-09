import { Suspense } from "react";
import { PantryBar } from "@/components/cart/pantry-bar";
import { SiteFooter } from "@/components/home/site-footer";
import { DemoBanner } from "@/components/store/demo-banner";
import { StoreHeader } from "@/components/store/store-header";
import { StoreShell } from "@/components/store/store-shell";

/** Layout común de la tienda: aviso de demostración (solo en desarrollo), encabezado, resumen de la despensa y pie. */
export default function StoreLayout({ children }: LayoutProps<"/[locale]">) {
  return (
    <StoreShell>
      <DemoBanner />
      <StoreHeader />
      <main className="flex-1 bg-shell-50">
        {children}
      </main>
      <SiteFooter />
      <Suspense>
        <PantryBar />
      </Suspense>
    </StoreShell>
  );
}
