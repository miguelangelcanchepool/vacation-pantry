import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getLocale, getTranslations } from "next-intl/server";
import { AddToCart } from "@/components/store/add-to-cart";
import { PriceTag } from "@/components/store/price-tag";
import { ProductCard } from "@/components/store/product-card";
import { ProductPhoto } from "@/components/store/product-photo";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { getProductBySlug, listCategories, listProductSlugs, listRelatedProducts } from "@/lib/catalog/repository";

export async function generateStaticParams() {
  const slugs = await listProductSlugs();
  // Con Cache Components se necesita al menos un parámetro conocido; un
  // catálogo vacío solo genera la página 404.
  return slugs.length > 0 ? slugs.map((slug) => ({ slug })) : [{ slug: "sin-productos" }];
}

async function currentLocale(): Promise<Locale> {
  return (await getLocale()) as Locale;
}

export async function generateMetadata({ params }: PageProps<"/[locale]/tienda/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const product = await getProductBySlug(slug);
  if (!product) notFound();
  const locale = await currentLocale();
  return {
    title: `${product.name[locale]} · Vacation Pantry`,
    description: product.description[locale] || undefined,
  };
}

/**
 * El parámetro de la URL se lee dentro de <Suspense> (patrón recomendado por
 * Next.js 16): el resto de la página se comparte entre todas las fichas y la
 * navegación es instantánea.
 */
export default function ProductPage({ params }: PageProps<"/[locale]/tienda/[slug]">) {
  return (
    <div className="mx-auto max-w-7xl px-5 py-8 sm:px-8 sm:py-12">
      <Suspense fallback={<ProductSkeleton />}>
        <ProductDetails params={params} />
      </Suspense>
    </div>
  );
}

function ProductSkeleton() {
  return (
    <div aria-busy="true" className="animate-pulse">
      <div className="h-4 w-64 rounded bg-shell-200" />
      <div className="mt-6 grid gap-8 md:grid-cols-2 lg:gap-16">
        <div className="aspect-square rounded-3xl bg-shell-200" />
        <div className="space-y-4">
          <div className="h-3 w-32 rounded bg-shell-200" />
          <div className="h-12 w-3/4 rounded bg-shell-200" />
          <div className="h-6 w-28 rounded bg-shell-200" />
          <div className="h-20 rounded bg-shell-200" />
        </div>
      </div>
    </div>
  );
}

async function ProductDetails({ params }: { params: PageProps<"/[locale]/tienda/[slug]">["params"] }) {
  const { slug } = await params;
  const product = await getProductBySlug(slug);
  if (!product) notFound();

  const locale = await currentLocale();
  const t = await getTranslations("Product");
  const store = await getTranslations("Store");
  const [categories, related] = await Promise.all([listCategories(), listRelatedProducts(product)]);
  const category = categories.find((c) => c.id === product.categoryId);
  const parent = category?.parentId ? categories.find((c) => c.id === category.parentId) : undefined;
  const trail = [parent, category].filter((c) => c !== undefined);

  return (
    <>
      <nav aria-label={t("breadcrumb")} className="text-sm text-ocean-900/60">
        <ol className="flex flex-wrap items-center gap-2">
          <li>
            <Link href="/tienda" className="hover:text-lagoon-600">
              {store("shop")}
            </Link>
          </li>
          {trail.map((c) => (
            <li key={c.id} className="flex items-center gap-2">
              <span aria-hidden="true">/</span>
              <Link href={`/tienda?category=${c.slug}`} className="hover:text-lagoon-600">
                {c.name[locale]}
              </Link>
            </li>
          ))}
          <li aria-hidden="true">/</li>
          <li aria-current="page" className="font-medium text-ocean-950">
            {product.name[locale]}
          </li>
        </ol>
      </nav>

      <div className="mt-6 grid gap-8 md:grid-cols-2 lg:gap-16">
        <div className="relative aspect-square overflow-hidden rounded-3xl bg-shell-100">
          <ProductPhoto
            src={product.image}
            alt={product.imageAlt?.[locale] ?? product.name[locale]}
            fallbackLabel={product.name[locale]}
            preload
            sizes="(min-width: 768px) 50vw, 100vw"
          />
        </div>

        <div className="flex flex-col">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-lagoon-600">
            {category?.name[locale]}
          </p>
          <h1 className="mt-3 font-display text-3xl leading-tight font-medium tracking-tight sm:text-5xl">
            {product.name[locale]}
          </h1>
          <p className="mt-2 text-sm text-ocean-900/60">
            {product.unit[locale]}
            {product.brand && <> · {product.brand}</>}
          </p>
          <div className="mt-6">
            <PriceTag cents={product.priceCents} compareAtCents={product.compareAtPriceCents} size="lg" />
          </div>
          {product.description[locale] && <p className="mt-6 text-lg leading-relaxed text-ocean-900/75">{product.description[locale]}</p>}

          <div className="mt-8 border-t border-ocean-900/10 pt-8">
            <AddToCart product={product} layout="detail" />
            {product.maxPerOrder && <p className="mt-2 text-xs text-ocean-900/55">{t("maxPerOrder", { count: product.maxPerOrder })}</p>}
          </div>

          <div className="mt-8 rounded-2xl bg-lagoon-100/60 p-5 text-sm leading-relaxed text-ocean-900/80">
            <p className="font-semibold text-ocean-950">{t("deliveryNoteTitle")}</p>
            <p className="mt-1">{t("deliveryNote")}</p>
          </div>
        </div>
      </div>

      {related.length > 0 && (
        <section aria-labelledby="related-title" className="mt-16 sm:mt-24">
          <h2 id="related-title" className="font-display text-2xl font-medium tracking-tight sm:text-3xl">
            {t("related")}
          </h2>
          <ul className="mt-6 grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-4">
            {related.map((p) => (
              <li key={p.id} className="flex">
                <ProductCard product={p} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
