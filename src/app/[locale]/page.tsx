import { Suspense } from "react";
import { PantryBar } from "@/components/cart/pantry-bar";
import { Benefits } from "@/components/home/benefits";
import { BestSellers } from "@/components/home/best-sellers";
import { Categories } from "@/components/home/categories";
import { Hero } from "@/components/home/hero";
import { HowItWorks } from "@/components/home/how-it-works";
import { PartnerVillas } from "@/components/home/partner-villas";
import { SiteFooter } from "@/components/home/site-footer";
import { SiteHeader } from "@/components/home/site-header";
import { DemoBanner } from "@/components/store/demo-banner";
import { StoreShell } from "@/components/store/store-shell";

/**
 * Página de inicio: "Your vacation, your groceries, your way."
 * Presenta el supermercado digital con el catálogo visible (o la demostración en desarrollo).
 */
export default function HomePage() {
  return (
    <StoreShell>
      <DemoBanner />
      <SiteHeader />
      <main className="flex-1">
        <Hero />
        {/* Catálogo leído en cada visita (en caché): el build no consulta Supabase. */}
        <Suspense>
          <Categories />
        </Suspense>
        <Suspense>
          <BestSellers />
        </Suspense>
        <HowItWorks />
        <Benefits />
        <PartnerVillas />
      </main>
      <SiteFooter />
      <PantryBar />
    </StoreShell>
  );
}
