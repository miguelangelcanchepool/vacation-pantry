"use client";

import { useTranslations } from "next-intl";
import { navItemsByKey, type NavKey } from "@/components/admin/shell/nav-config";
import { Card, EmptyState } from "@/components/admin/ui/layout";
import { ModuleFrame } from "./shared";

/**
 * Modo Supabase: módulo aún sin conexión a la base de datos. No muestra datos
 * de demostración; indica que el módulo espera sus tablas o su conexión.
 */
export function NotConnectedView({ module }: { module: NavKey }) {
  const t = useTranslations("Admin");
  return (
    <ModuleFrame module={module}>
      <Card>
        <EmptyState icon={navItemsByKey[module].icon} title={t("live.notConnectedTitle")} text={t("live.notConnectedText")} />
      </Card>
    </ModuleFrame>
  );
}
