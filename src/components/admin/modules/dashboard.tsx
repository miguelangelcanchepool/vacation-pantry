"use client";

import { useLocale, useTranslations } from "next-intl";
import { useAdminRuntime } from "@/components/admin/runtime";
import { Card, EmptyState, StatCard } from "@/components/admin/ui/layout";
import { Icon, type IconName } from "@/components/admin/ui/icon";
import { useEffect } from "react";
import { navGroups } from "@/components/admin/shell/nav-config";
import { Link, useRouter } from "@/i18n/navigation";
import type { Permission } from "@/lib/admin/permissions";
import { formatDateTime, formatDay, formatTimeRange, formatUsdApprox } from "@/lib/admin/format";
import { ORDER_STATUSES } from "@/lib/admin/statuses";
import { dashboardService, useServiceQuery, type DashboardAlert } from "@/services/admin";
import { LiveDashboardView } from "./live-dashboard";
import { Loading, ModuleFrame, OrderStatusBadge, PaymentStatusBadge, useMoney, ZoneLabel } from "./shared";

const ALERT_ICON: Record<DashboardAlert["kind"], IconName> = {
  unpaidOverdue: "clock",
  transferToVerify: "payments",
  substitutionExpired: "alert",
  substitutionPending: "substitutions",
  unassignedDelivery: "deliveries",
};

const ALERT_HREF: Record<DashboardAlert["kind"], string> = {
  unpaidOverdue: "/admin/orders",
  transferToVerify: "/admin/payments",
  substitutionExpired: "/admin/substitutions",
  substitutionPending: "/admin/substitutions",
  unassignedDelivery: "/admin/deliveries",
};

/** Dashboard: datos reales disponibles en Supabase; datos ficticios en demo. */
export function DashboardView() {
  const runtime = useAdminRuntime();
  if (runtime.mode === "supabase" && !runtime.account.permissions.includes("reports.read")) {
    return <StartRedirect permissions={runtime.account.permissions} />;
  }
  return runtime.mode === "supabase" ? <LiveDashboardView /> : <DemoDashboardView />;
}

/** Roles sin reportes (Encargado, Operador): empiezan en su primera sección. */
function StartRedirect({ permissions }: { permissions: Permission[] }) {
  const router = useRouter();
  const first = navGroups.flatMap((group) => group.items).find((item) => item.href !== "/admin" && permissions.includes(item.permission));
  useEffect(() => {
    if (first) router.replace(first.href);
  }, [first, router]);
  return <Loading />;
}

function DemoDashboardView() {
  const t = useTranslations("Admin.dashboard");
  const ts = useTranslations("Admin.status.order");
  const locale = useLocale();
  const money = useMoney();
  const { data } = useServiceQuery(() => dashboardService.getDashboard());

  return (
    <ModuleFrame module="dashboard">
      {!data ? (
        <Loading />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              icon="payments"
              label={t("netCollected")}
              value={money(data.netCollected7dCents)}
              hint={`${data.netCollected7dUsdCents !== null ? `${formatUsdApprox(data.netCollected7dUsdCents, locale)} · ` : ""}${t("netCollectedHint", { count: data.paidOrders7d })}`}
            />
            <StatCard icon="orders" label={t("inOperation")} value={String(data.inOperation)} hint={t("inOperationHint")} />
            <StatCard
              icon="deliveries"
              label={t("deliveriesToday")}
              value={String(data.deliveriesToday)}
              hint={t("deliveriesTomorrow", { count: data.deliveriesTomorrow })}
            />
            <StatCard icon="clock" label={t("pendingPayment")} value={String(data.pendingPayment)} hint={t("pendingPaymentHint")} />
          </div>

          <div className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
            <Card title={t("attention")} description={t("attentionHint")} padded={false}>
              {data.alerts.length === 0 ? (
                <EmptyState icon="check" title={t("noAlerts")} />
              ) : (
                <ul className="divide-y divide-ocean-900/[0.07]">
                  {data.alerts.map((alert, index) => (
                    <li key={`${alert.kind}-${alert.orderNumber}-${index}`}>
                      <Link
                        href={alert.kind === "unpaidOverdue" ? `/admin/orders/${alert.orderNumber}` : ALERT_HREF[alert.kind]}
                        className="flex items-start gap-3 px-5 py-3.5 transition-colors hover:bg-shell-50"
                      >
                        <span
                          className={`mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg ${
                            alert.kind === "substitutionExpired" || alert.kind === "unpaidOverdue"
                              ? "bg-coral-100 text-coral-600"
                              : "bg-mango-100 text-mango-700"
                          }`}
                        >
                          <Icon name={ALERT_ICON[alert.kind]} className="size-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium text-ocean-950">
                            {t(`alerts.${alert.kind}`, { order: alert.orderNumber })}
                          </span>
                          <span className="block text-xs text-ocean-900/60">
                            {alert.kind === "substitutionPending"
                              ? t("alerts.expiresAt", { time: formatDateTime(alert.expiresAt, locale) })
                              : alert.kind === "unassignedDelivery"
                                ? t("alerts.deliveryOn", { date: formatDay(alert.deliveryDate, locale) })
                                : t(`alerts.${alert.kind}Hint`)}
                          </span>
                        </span>
                        <Icon name="chevronRight" className="mt-1.5 size-4 text-ocean-900/35" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card title={t("statusBreakdown")}>
              <ul className="space-y-2.5">
                {ORDER_STATUSES.map((status) => {
                  const count = data.statusCounts[status];
                  const max = Math.max(...Object.values(data.statusCounts), 1);
                  return (
                    <li key={status} className="grid grid-cols-[minmax(0,11rem)_1fr_2rem] items-center gap-3 text-sm">
                      <span className="truncate text-ocean-900/75">{ts(status)}</span>
                      <span className="h-2 overflow-hidden rounded-full bg-shell-100" aria-hidden="true">
                        <span className="block h-full rounded-full bg-lagoon-500" style={{ width: `${(count / max) * 100}%` }} />
                      </span>
                      <span className="text-right font-semibold tabular-nums text-ocean-950">{count}</span>
                    </li>
                  );
                })}
              </ul>
            </Card>
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            <Card
              title={t("upcoming")}
              description={t("upcomingHint")}
              padded={false}
              actions={<Link href="/admin/deliveries" className="text-sm font-semibold text-lagoon-600 hover:underline">{t("seeAll")}</Link>}
            >
              {data.upcoming.length === 0 ? (
                <EmptyState icon="deliveries" title={t("noUpcoming")} />
              ) : (
                <ul className="divide-y divide-ocean-900/[0.07]">
                  {data.upcoming.map((item) => (
                    <li key={item.orderNumber} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-5 py-3.5">
                      <div className="w-28 shrink-0 text-sm">
                        <p className="font-semibold text-ocean-950">{formatDay(item.deliveryDate, locale, true)}</p>
                        <p className="text-xs text-ocean-900/60">{formatTimeRange(item.deliveryWindowStart, item.deliveryWindowEnd, locale)}</p>
                      </div>
                      <div className="min-w-0 flex-1 text-sm">
                        <Link href={`/admin/orders/${item.orderNumber}`} className="font-semibold text-ocean-950 hover:text-lagoon-600 hover:underline">
                          {item.orderNumber}
                        </Link>
                        <p className="truncate text-xs text-ocean-900/60">
                          {item.propertyName} · <ZoneLabel zone={item.zone} /> · {item.assigneeName ?? t("unassigned")}
                        </p>
                      </div>
                      <OrderStatusBadge status={item.status} />
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card
              title={t("recent")}
              padded={false}
              actions={<Link href="/admin/orders" className="text-sm font-semibold text-lagoon-600 hover:underline">{t("seeAll")}</Link>}
            >
              <ul className="divide-y divide-ocean-900/[0.07]">
                {data.recentOrders.map((order) => (
                  <li key={order.orderNumber} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-5 py-3.5">
                    <div className="min-w-0 flex-1 text-sm">
                      <Link href={`/admin/orders/${order.orderNumber}`} className="font-semibold text-ocean-950 hover:text-lagoon-600 hover:underline">
                        {order.orderNumber}
                      </Link>
                      <p className="truncate text-xs text-ocean-900/60">
                        {order.customerName} · {formatDateTime(order.placedAt, locale)}
                      </p>
                    </div>
                    <span className="text-sm font-semibold tabular-nums">{money(order.totalCents)}</span>
                    <div className="flex flex-wrap gap-1.5">
                      <OrderStatusBadge status={order.status} />
                      <PaymentStatusBadge status={order.paymentStatus} />
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          </div>

          <p className="text-xs text-ocean-900/55">
            {t("footnote", { rate: data.exchangeRate ?? "—" })}
          </p>
        </>
      )}
    </ModuleFrame>
  );
}
