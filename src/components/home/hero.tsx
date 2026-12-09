import Image from "next/image";
import { getTranslations } from "next-intl/server";
import { homeImages } from "@/content/images";
import { Link } from "@/i18n/navigation";
import { isStoreDemo } from "@/lib/store/data-source";
import { sectionIds } from "./nav-links";

export async function Hero() {
  const t = await getTranslations("Hero");

  return (
    <section
      aria-labelledby="hero-title"
      className="relative isolate flex min-h-[calc(100svh-4rem)] items-end overflow-hidden bg-ocean-950 sm:items-center"
    >
      <Image
        src={homeImages.hero}
        alt={t("imageAlt")}
        fill
        preload
        sizes="100vw"
        className="-z-20 object-cover object-[60%_center]"
      />
      {/* Degradado océano: legibilidad del texto sin apagar la fotografía */}
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10 bg-gradient-to-t from-ocean-950/95 via-ocean-950/55 to-ocean-950/10 sm:bg-gradient-to-r sm:from-ocean-950/90 sm:via-ocean-950/55 sm:to-transparent"
      />

      <div className="mx-auto w-full max-w-7xl px-5 pb-14 pt-32 sm:px-8 sm:py-24">
        <div className="max-w-2xl">
          <p className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-xs font-medium tracking-wide text-shell-50 backdrop-blur-sm">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-mango-400" />
            {t("eyebrow")}
          </p>
          <h1
            id="hero-title"
            className="mt-6 font-display text-4xl leading-[1.05] font-medium tracking-tight text-balance text-shell-50 sm:text-6xl lg:text-7xl"
          >
            {t("title")}
          </h1>
          <p className="mt-6 max-w-xl text-base leading-relaxed text-pretty text-shell-50/85 sm:text-lg">
            {t("subtitle")}
          </p>
          <div className="mt-9 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Link
              href="/tienda"
              className="rounded-full bg-lagoon-500 px-7 py-3.5 text-center text-sm font-semibold text-ocean-950 shadow-lg shadow-ocean-950/20 transition-colors hover:bg-lagoon-300"
            >
              {t("primary")}
            </Link>
            <a
              href={`#${sectionIds.howItWorks}`}
              className="rounded-full border border-white/30 px-7 py-3.5 text-center text-sm font-semibold text-shell-50 transition-colors hover:bg-white/10"
            >
              {t("secondary")}
            </a>
          </div>
          {isStoreDemo() && <p className="mt-8 text-sm text-shell-50/65">{t("notice")}</p>}
        </div>
      </div>
    </section>
  );
}
