import Image from "next/image";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { homeImages } from "@/content/images";
import { sectionIds } from "./nav-links";
import { SectionHeading } from "./section-heading";

const stroke = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

// Íconos lineales propios (sin librerías externas).
const icons: Record<string, ReactNode> = {
  time: (
    <>
      <circle cx="12" cy="12" r="8.5" {...stroke} />
      <path d="M12 7.5V12l3 2" {...stroke} />
    </>
  ),
  fresh: (
    <>
      <path d="M5 19c0-8 5-13 14-14-1 9-6 14-14 14z" {...stroke} />
      <path d="M5 19l7-7" {...stroke} />
    </>
  ),
  planned: (
    <>
      <rect x="4" y="5.5" width="16" height="14" rx="2.5" {...stroke} />
      <path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" {...stroke} />
    </>
  ),
  bilingual: (
    <>
      <path d="M4 6h9M8.5 4v2M6 6c.5 3 2.5 5.5 5.5 6.5M11 6c-.5 3-2.5 5.5-5.5 6.5" {...stroke} />
      <path d="M12.5 20l3.5-8 3.5 8M13.7 17.3h4.6" {...stroke} />
    </>
  ),
};

const benefitKeys = ["time", "fresh", "planned", "bilingual"] as const;

export async function Benefits() {
  const t = await getTranslations("Benefits");

  return (
    <section
      id={sectionIds.benefits}
      aria-labelledby="benefits-title"
      className="bg-shell-50 py-20 sm:py-28"
    >
      <div className="mx-auto grid max-w-7xl items-center gap-12 px-5 sm:px-8 lg:grid-cols-[5fr_6fr] lg:gap-20">
        <div className="relative aspect-[4/5] overflow-hidden rounded-3xl lg:aspect-[4/5]">
          <Image
            src={homeImages.benefits}
            alt={t("imageAlt")}
            fill
            sizes="(min-width: 1024px) 500px, 100vw"
            className="object-cover"
          />
        </div>

        <div>
          <SectionHeading id="benefits-title" eyebrow={t("eyebrow")} title={t("title")} />
          <ul className="mt-10 grid gap-8 sm:grid-cols-2">
            {benefitKeys.map((key) => (
              <li key={key}>
                <span className="grid size-11 place-items-center rounded-2xl bg-lagoon-100 text-lagoon-600">
                  <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
                    {icons[key]}
                  </svg>
                </span>
                <h3 className="mt-4 font-semibold text-ocean-950">
                  {t(`items.${key}.title`)}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-ocean-900/70">
                  {t(`items.${key}.description`)}
                </p>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
