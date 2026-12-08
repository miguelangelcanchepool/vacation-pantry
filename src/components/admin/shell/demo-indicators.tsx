"use client";

import { useTranslations } from "next-intl";
import { discardDemoChanges, useDemoSession } from "@/components/admin/demo/demo-session";
import { Icon } from "@/components/admin/ui/icon";

/** Franja superior permanente: el portal está en modo demostración. */
export function DemoBanner() {
  const t = useTranslations("Admin.demo");
  return (
    <div className="flex items-center justify-center gap-2 bg-mango-100 px-4 py-1.5 text-center text-xs font-medium text-mango-700">
      <Icon name="info" className="size-3.5" />
      {t("banner")}
    </div>
  );
}

/**
 * Aviso de cambios temporales (opción B): aparece en cuanto se modifica algo en
 * pantalla, recuerda que no se guardó y permite descartarlo.
 */
export function UnsavedChangesNotice() {
  const t = useTranslations("Admin.demo");
  const { changes } = useDemoSession();
  if (changes.length === 0) return null;

  return (
    <div
      role="status"
      className="sticky top-16 z-20 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-mango-400/40 bg-mango-100 px-5 py-2.5 text-sm text-mango-700 sm:px-8"
    >
      <p className="flex items-start gap-2">
        <Icon name="alert" className="mt-0.5 size-4" />
        <span>
          <strong className="font-semibold">{t("unsaved", { count: changes.length })}.</strong>{" "}
          {t("unsavedHint")}
        </span>
      </p>
      <button
        type="button"
        onClick={discardDemoChanges}
        className="rounded-lg border border-mango-700/25 bg-white/70 px-3 py-1 text-xs font-semibold text-mango-700 transition-colors hover:bg-white"
      >
        {t("discard")}
      </button>
    </div>
  );
}
