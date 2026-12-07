import { getTranslations } from "next-intl/server";

/** Aviso permanente: tienda de demostración. */
export async function DemoBanner() {
  const t = await getTranslations("Store");
  return (
    <div className="bg-mango-400 px-5 py-2 text-center text-xs font-medium text-ocean-950">
      {t("demoBanner")}
    </div>
  );
}
