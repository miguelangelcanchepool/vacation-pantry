import { getLocale, getTranslations } from "next-intl/server";
import { partnerVillas } from "@/content/partner-villas";
import { SectionHeading } from "./section-heading";
import { VillaCarousel, type VillaCard } from "./villa-carousel";

/** "Our Partner Villas": propiedades con colaboración comercial (por ahora, ejemplos de demostración). */
export async function PartnerVillas() {
  const t = await getTranslations("PartnerVillas");
  const catalog = await getTranslations("Catalog");
  const locale = (await getLocale()) === "en" ? "en" : "es";

  if (partnerVillas.length === 0) return null;

  const villas: VillaCard[] = partnerVillas.map((villa) => ({
    id: villa.id,
    name: villa.name,
    location: villa.location[locale],
    image: villa.image,
    imageAlt: villa.imageAlt[locale],
    url: villa.url,
    badge: villa.demo ? t("demoBadge") : undefined,
  }));
  const hasDemo = partnerVillas.some((villa) => villa.demo);

  return (
    <section id="partner-villas" aria-labelledby="partner-villas-title" className="bg-shell-100 py-20 sm:py-28">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <SectionHeading id="partner-villas-title" eyebrow={t("eyebrow")} title={t("title")} intro={t("intro")} />
        {hasDemo && <p className="mt-3 text-xs text-ocean-900/55">{t("demoNote")}</p>}
        <div className="mt-10">
          <VillaCarousel
            villas={villas}
            visitLabel={t("visit")}
            previousLabel={catalog("previous")}
            nextLabel={catalog("next")}
          />
        </div>
      </div>
    </section>
  );
}
