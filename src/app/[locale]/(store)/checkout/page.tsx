import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { CheckoutFlow } from "@/components/checkout/checkout-flow";
import { PageIntro } from "@/components/store/page-intro";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Checkout");
  return { title: `${t("title")} · Vacation Pantry`, robots: { index: false } };
}

export default async function CheckoutPage() {
  const t = await getTranslations("Checkout");
  return (
    <>
      <PageIntro eyebrow={t("eyebrow")} title={t("title")} intro={t("intro")} />
      <div className="mx-auto max-w-7xl px-5 py-10 sm:px-8 sm:py-14">
        <CheckoutFlow />
      </div>
    </>
  );
}
