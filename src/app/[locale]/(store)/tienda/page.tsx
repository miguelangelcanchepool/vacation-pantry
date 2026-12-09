import type { Metadata } from "next";
import Image from "next/image";
import { Suspense } from "react";
import { connection } from "next/server";
import { getTranslations } from "next-intl/server";
import { CatalogBrowser, CatalogBrowserFromUrl } from "@/components/store/catalog-browser";
import { storeImages } from "@/content/images";
import { listCategories, listProducts } from "@/lib/catalog/repository";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Shop");
  return { title: `${t("metaTitle")} · Vacation Pantry`, description: t("intro") };
}

export default async function ShopPage() {
  const t = await getTranslations("Shop");

  return (
    <>
      <div className="relative isolate overflow-hidden bg-ocean-950">
        <Image
          src={storeImages.banner}
          alt=""
          fill
          preload
          sizes="100vw"
          className="-z-20 object-cover object-center opacity-60"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-10 bg-gradient-to-r from-ocean-950/95 via-ocean-950/70 to-ocean-950/20"
        />
        <div className="mx-auto max-w-7xl px-5 py-12 sm:px-8 sm:py-16">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-lagoon-300">{t("eyebrow")}</p>
          <h1 className="mt-3 max-w-2xl font-display text-3xl leading-tight font-medium tracking-tight text-balance text-shell-50 sm:text-5xl">
            {t("title")}
          </h1>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-pretty text-shell-50/80 sm:text-lg">
            {t("intro")}
          </p>
        </div>
      </div>

      <section aria-label={t("catalogLabel")} className="mx-auto max-w-7xl px-5 py-10 sm:px-8 sm:py-12">
        <Suspense fallback={<p className="text-sm text-ocean-900/60">{t("loading")}</p>}>
          <ShopCatalog />
        </Suspense>
      </section>
    </>
  );
}

/**
 * El catálogo se lee al recibir la visita, no al compilar: el despliegue no
 * depende de Supabase ni de los productos cargados. La lectura sigue en caché
 * (`"use cache"`, etiqueta `catalog`) y un error de Supabase se muestra como
 * error, nunca como un catálogo vacío.
 */
async function ShopCatalog() {
  await connection();
  const [categories, products] = await Promise.all([listCategories(), listProducts()]);
  const props = { products, categories };
  // El catálogo completo va en el HTML de la respuesta; los filtros de la URL se aplican en el navegador.
  return (
    <Suspense fallback={<CatalogBrowser {...props} />}>
      <CatalogBrowserFromUrl {...props} />
    </Suspense>
  );
}
