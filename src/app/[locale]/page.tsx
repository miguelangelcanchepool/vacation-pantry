import { PantryBar } from "@/components/cart/pantry-bar";
import { Benefits } from "@/components/home/benefits";
import { BestSellers } from "@/components/home/best-sellers";
import { Categories } from "@/components/home/categories";
import { Hero } from "@/components/home/hero";
import { HowItWorks } from "@/components/home/how-it-works";
import { PartnerVillas } from "@/components/home/partner-villas";
import { SiteFooter } from "@/components/home/site-footer";
import { SiteHeader } from "@/components/home/site-header";

/**
 * Página de inicio: "Your vacation, your groceries, your way."
 * Presenta el supermercado digital; los productos vienen del catálogo de demostración.
 */
export default function HomePage() {
  return (
    <>
      <SiteHeader />
      <main className="flex-1">
        <Hero />
        <Categories />
        <BestSellers />
        <HowItWorks />
        <Benefits />
        <PartnerVillas />
      </main>
      <SiteFooter />
      <PantryBar />
    </>
  );
}
