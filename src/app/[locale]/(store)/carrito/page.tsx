import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { CartView } from "@/components/cart/cart-view";
import { PageIntro } from "@/components/store/page-intro";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Cart");
  return { title: `${t("title")} · Vacation Pantry` };
}

export default async function CartPage() {
  const t = await getTranslations("Cart");
  return (
    <>
      <PageIntro eyebrow={t("eyebrow")} title={t("title")} />
      <div className="mx-auto max-w-7xl px-5 py-10 sm:px-8 sm:py-14">
        <CartView />
      </div>
    </>
  );
}
