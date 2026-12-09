import { connection } from "next/server";
import { getTranslations } from "next-intl/server";
import { ProductRail } from "@/components/store/product-rail";
import { Link } from "@/i18n/navigation";
import { listHighlighted } from "@/lib/catalog/repository";
import { isStoreDemo } from "@/lib/store/data-source";
import { sectionIds } from "./nav-links";

/** Productos destacados en la página de inicio (secciones comerciales del panel). */
export async function BestSellers() {
  // Se lee al recibir la visita (no al compilar); va dentro de <Suspense> en la página.
  await connection();
  const t = await getTranslations("HomeProducts");
  const catalog = await getTranslations("Catalog");
  const demo = isStoreDemo();
  const [bestSellers, recommended] = await Promise.all([
    listHighlighted("bestSeller"),
    listHighlighted("recommended"),
  ]);

  if (bestSellers.length === 0 && recommended.length === 0) return null;

  return (
    <section id={sectionIds.bestSellers} aria-label={t("label")} className="bg-shell-50 py-20 sm:py-28">
      <div className="mx-auto max-w-7xl space-y-16 px-5 sm:space-y-20 sm:px-8">
        <ProductRail
          id="home-best-sellers"
          eyebrow={catalog("sections.bestSeller.eyebrow")}
          title={catalog("sections.bestSeller.title")}
          note={demo ? catalog("demoSelection") : undefined}
          products={bestSellers}
        />
        <ProductRail
          id="home-recommended"
          eyebrow={catalog("sections.recommended.eyebrow")}
          title={catalog("sections.recommended.title")}
          note={demo ? catalog("demoSelection") : undefined}
          products={recommended}
        />
        <div className="flex justify-center">
          <Link
            href="/tienda"
            className="inline-flex items-center gap-2 rounded-full bg-ocean-900 px-7 py-3.5 text-sm font-semibold text-shell-50 transition-colors hover:bg-ocean-800"
          >
            {t("cta")}
            <span aria-hidden="true">→</span>
          </Link>
        </div>
      </div>
    </section>
  );
}
