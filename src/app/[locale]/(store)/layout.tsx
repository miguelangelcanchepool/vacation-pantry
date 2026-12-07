import { PantryBar } from "@/components/cart/pantry-bar";
import { SiteFooter } from "@/components/home/site-footer";
import { DemoBanner } from "@/components/store/demo-banner";
import { StoreHeader } from "@/components/store/store-header";

/** Layout común de la tienda: aviso de demostración, encabezado, resumen de la despensa y pie. */
export default function StoreLayout({ children }: LayoutProps<"/[locale]">) {
  return (
    <>
      <DemoBanner />
      <StoreHeader />
      <main className="flex-1 bg-shell-50">
        {children}
      </main>
      <SiteFooter />
      <PantryBar />
    </>
  );
}
