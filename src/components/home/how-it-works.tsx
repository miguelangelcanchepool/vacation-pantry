import Image from "next/image";
import { getTranslations } from "next-intl/server";
import { homeImages } from "@/content/images";
import { sectionIds } from "./nav-links";
import { SectionHeading } from "./section-heading";

const stepKeys = ["one", "two", "three", "four"] as const;

export async function HowItWorks() {
  const t = await getTranslations("HowItWorks");

  return (
    <section
      id={sectionIds.howItWorks}
      aria-labelledby="how-title"
      className="relative isolate overflow-hidden bg-ocean-950 py-20 sm:py-28"
    >
      <Image
        src={homeImages.sea}
        alt=""
        fill
        sizes="100vw"
        className="-z-20 object-cover opacity-35"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10 bg-gradient-to-b from-ocean-950/90 via-ocean-900/80 to-ocean-950/95"
      />

      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <SectionHeading
          id="how-title"
          eyebrow={t("eyebrow")}
          title={t("title")}
          tone="light"
        />

        <ol className="mt-14 grid gap-px overflow-hidden rounded-3xl bg-white/10 sm:grid-cols-2 lg:grid-cols-4">
          {stepKeys.map((key, index) => (
            <li key={key} className="bg-ocean-950/60 p-7 backdrop-blur-sm sm:p-8">
              <span
                aria-hidden="true"
                className="font-display text-5xl font-light text-lagoon-300"
              >
                {index + 1}
              </span>
              <h3 className="mt-5 text-lg font-semibold text-shell-50">
                {t(`steps.${key}.title`)}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-shell-50/75">
                {t(`steps.${key}.description`)}
              </p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
