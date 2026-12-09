"use client";

import { useLocale, useTranslations } from "next-intl";
import { AccountSummaryCard } from "@/components/admin/auth/real-portal-home";
import { navItemsByKey, type NavKey } from "@/components/admin/shell/nav-config";
import { Badge } from "@/components/admin/ui/badge";
import { Icon } from "@/components/admin/ui/icon";
import { Card, StatCard } from "@/components/admin/ui/layout";
import { Link } from "@/i18n/navigation";
import { formatDateTime, formatUsdApprox } from "@/lib/admin/format";
import { approxUsdCents } from "@/lib/business-rules";
import { dashboardService, useServiceQuery, type LiveOverview } from "@/services/admin";
import { Loading, ModuleFrame, RuleError, useMoney } from "./shared";

/** Configuración que falta antes de vender, con el módulo que la resuelve. */
const SETUP_LINKS: Array<{ key: keyof LiveOverview["setup"]; module: NavKey }> = [
  { key: "exchangeRate", module: "exchangeRates" },
  { key: "taxProfiles", module: "taxProfiles" },
  { key: "deliveryFeeTaxProfile", module: "store" },
  { key: "transferWhatsapp", module: "store" },
  { key: "transferInstructions", module: "store" },
];

/** Módulos sin tablas en la base (Etapa A) o pendientes de conexión. */
const PENDING_MODULES: NavKey[] = [
  "orders",
  "deliveries",
  "substitutions",
  "payments",
  "coupons",
  "customers",
  "directory",
  "villas",
  "users",
  "audit",
];

/**
 * Dashboard en modo Supabase: solo datos reales de la Etapa A. Las cifras de
 * pedidos, pagos y entregas no se muestran hasta que existan sus tablas.
 */
export function LiveDashboardView() {
  const t = useTranslations("Admin");
  const locale = useLocale();
  const money = useMoney();
  const { data, error } = useServiceQuery(() => dashboardService.getLiveOverview());

  return (
    <ModuleFrame module="dashboard">
      <RuleError error={error} />
      {error ? null : !data ? (
        <Loading />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              icon="exchange"
              label={t("live.exchangeRate")}
              value={data.exchangeRate ? `${data.exchangeRate.mxnPerUnit.toFixed(4)} MXN` : t("ui.notSet")}
              hint={
                data.exchangeRate
                  ? t("live.exchangeRateHint", {
                      since: formatDateTime(data.exchangeRate.effectiveFrom, locale),
                      usd: formatUsdApprox(approxUsdCents(100000, data.exchangeRate.mxnPerUnit), locale),
                    })
                  : t("live.exchangeRateNone", { scheduled: data.scheduledRates })
              }
            />
            <StatCard
              icon="tax"
              label={t("live.taxProfiles")}
              value={t("live.taxProfilesValue", { active: data.taxProfiles.active, total: data.taxProfiles.total })}
              hint={t("live.taxProfilesHint")}
            />
            <StatCard
              icon="clock"
              label={t("live.leadTime")}
              value={t("live.hours", { count: data.settings.minLeadHours })}
              hint={t("live.leadTimeHint", {
                unpaid: data.settings.unpaidOrderExpiryHours,
                substitution: data.settings.substitutionResponseHours,
              })}
            />
            <StatCard
              icon="deliveries"
              label={t("live.deliveryFee")}
              value={money(data.settings.deliveryFeeCents)}
              hint={data.settings.pricesIncludeTax ? t("live.pricesIncludeTax") : t("live.pricesExcludeTax")}
            />
          </div>

          <div className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
            <Card title={t("live.setupTitle")} description={t("live.setupHint")} padded={false}>
              <ul className="divide-y divide-ocean-900/[0.07]">
                {SETUP_LINKS.map(({ key, module }) => {
                  const done = data.setup[key];
                  return (
                    <li key={key}>
                      <Link
                        href={navItemsByKey[module].href}
                        className="flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-shell-50"
                      >
                        <span
                          className={`grid size-8 shrink-0 place-items-center rounded-lg ${
                            done ? "bg-lagoon-100 text-lagoon-600" : "bg-mango-100 text-mango-700"
                          }`}
                        >
                          <Icon name={done ? "check" : "alert"} className="size-4" />
                        </span>
                        <span className="min-w-0 flex-1 text-sm text-ocean-950">{t(`live.setup.${key}`)}</span>
                        <Badge tone={done ? "success" : "warning"}>{done ? t("live.done") : t("live.missing")}</Badge>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </Card>

            <AccountSummaryCard />
          </div>

          <Card title={t("live.pendingTitle")} description={t("live.pendingHint")}>
            <ul className="flex flex-wrap gap-2">
              {PENDING_MODULES.map((module) => (
                <li key={module}>
                  <Badge tone="neutral">{t(`modules.${module}.title`)}</Badge>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-xs text-ocean-900/60">
              {t("live.updated", { time: formatDateTime(data.settings.updatedAt, locale), rates: data.totalRates })}
            </p>
          </Card>
        </>
      )}
    </ModuleFrame>
  );
}
