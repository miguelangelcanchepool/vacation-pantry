import type { Metadata } from "next";
import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { CheckoutFlow } from "@/components/checkout/checkout-flow";
import { PageIntro } from "@/components/store/page-intro";
import { getCheckoutOptions } from "@/lib/checkout/server";
import { isStoreDemo } from "@/lib/store/data-source";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Checkout");
  return { title: `${t("title")} · Vacation Pantry`, robots: { index: false } };
}

/** Horarios y métodos de pago se leen en cada solicitud (dentro de Suspense). */
async function RealCheckout() {
  const options = await getCheckoutOptions();
  return <CheckoutFlow options={options} />;
}

export default async function CheckoutPage() {
  const t = await getTranslations("Checkout");
  const demo = isStoreDemo();
  return (
    <>
      <PageIntro
        eyebrow={demo ? t("eyebrow") : t("realEyebrow")}
        title={t("title")}
        intro={demo ? t("intro") : t("realIntro")}
      />
      <div className="mx-auto max-w-7xl px-5 py-10 sm:px-8 sm:py-14">
        {demo ? (
          <CheckoutFlow options={null} />
        ) : (
          <Suspense fallback={<div aria-busy="true" className="h-96 animate-pulse rounded-3xl bg-white/70" />}>
            <RealCheckout />
          </Suspense>
        )}
      </div>
    </>
  );
}
