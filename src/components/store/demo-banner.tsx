import { getTranslations } from "next-intl/server";
import { isStoreDemo } from "@/lib/store/data-source";

/** Aviso permanente: solo en la tienda de demostración (desarrollo). */
export async function DemoBanner() {
  if (!isStoreDemo()) return null;
  const t = await getTranslations("Store");
  return (
    <div className="bg-mango-400 px-5 py-2 text-center text-xs font-medium text-ocean-950">
      {t("demoBanner")}
    </div>
  );
}
