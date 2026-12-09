import { connection } from "next/server";
import { getLocale, getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { ProductPhoto } from "@/components/store/product-photo";
import { listTopCategories } from "@/lib/catalog/repository";
import { sectionIds } from "./nav-links";
import { SectionHeading } from "./section-heading";

/** Las categorías de la tienda; cada una abre la tienda filtrada. */
export async function Categories() {
  // Se lee al recibir la visita (no al compilar); va dentro de <Suspense> en la página.
  await connection();
  const t = await getTranslations("Categories");
  const locale = (await getLocale()) as Locale;
  const categories = await listTopCategories();
  if (categories.length === 0) return null;

  return (
    <section
      id={sectionIds.categories}
      aria-labelledby="categories-title"
      className="bg-shell-100 py-20 sm:py-28"
    >
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <SectionHeading id="categories-title" eyebrow={t("eyebrow")} title={t("title")} intro={t("intro")} />

        <ul className="mt-12 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-5">
          {categories.map((category) => (
            <li key={category.id}>
              <Link
                href={`/tienda?category=${category.slug}`}
                className="group relative isolate flex aspect-[4/5] flex-col justify-end overflow-hidden rounded-2xl bg-ocean-900 p-4 sm:aspect-[4/3] sm:rounded-3xl sm:p-6"
              >
                <span className="absolute inset-0 -z-10">
                  <ProductPhoto
                    src={category.image}
                    alt=""
                    fallbackLabel={category.name[locale]}
                    sizes="(min-width: 640px) 400px, 50vw"
                    className="object-cover transition-transform duration-700 group-hover:scale-105"
                  />
                </span>
                <span
                  aria-hidden="true"
                  className="absolute inset-0 -z-10 bg-gradient-to-t from-ocean-950/85 via-ocean-950/25 to-transparent"
                />
                <span className="font-display text-lg leading-tight font-medium text-shell-50 sm:text-2xl">
                  {category.name[locale]}
                </span>
                <span className="mt-1 hidden text-sm text-shell-50/80 sm:block">
                  {category.description[locale]}
                </span>
                <span className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-lagoon-300 sm:text-sm">
                  {t("shopCategory")}
                  <span aria-hidden="true" className="transition-transform group-hover:translate-x-0.5">
                    →
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
