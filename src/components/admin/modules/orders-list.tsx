"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/admin/ui/button";
import { DataTable, type Column } from "@/components/admin/ui/data-table";
import { FilterSelect, SearchInput } from "@/components/admin/ui/form";
import { Card, EmptyState } from "@/components/admin/ui/layout";
import { Link } from "@/i18n/navigation";
import { formatDateTime, formatDay, formatTimeRange } from "@/lib/admin/format";
import { ORDER_STATUSES, PAYMENT_STATUSES } from "@/lib/admin/statuses";
import { isSupabaseMode, ordersService, useServiceAction, useServiceQuery, type OrderSummary } from "@/services/admin";
import {
  FilterBar,
  Loading,
  ModuleFrame,
  OrderStatusBadge,
  PaymentStatusBadge,
  RuleError,
  SimulationNotice,
  useMoney,
  ZoneLabel,
} from "./shared";

export function OrdersListView() {
  const t = useTranslations("Admin");
  const locale = useLocale();
  const money = useMoney();
  const { data } = useServiceQuery(() => ordersService.listOrders());
  const action = useServiceAction();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [payment, setPayment] = useState("all");
  const [zone, setZone] = useState("all");
  // V2 no registra zona en el pedido ni un proceso manual de vencimiento: solo en la demostración.
  const live = isSupabaseMode();
  const [jobResult, setJobResult] = useState<string[] | null>(null);

  const q = query.trim().toLowerCase();
  const rows = (data ?? []).filter(
    (order) =>
      (status === "all" || order.status === status) &&
      (payment === "all" || order.paymentStatus === payment) &&
      (zone === "all" || order.zone === zone) &&
      (!q ||
        [order.orderNumber, order.customerName, order.customerEmail, order.propertyName].some((value) => value.toLowerCase().includes(q))),
  );

  const columns: Column<OrderSummary>[] = [
    {
      key: "number",
      header: t("orders.colOrder"),
      cell: (order) => (
        <div>
          <Link href={`/admin/orders/${order.orderNumber}`} className="font-semibold text-ocean-950 hover:text-lagoon-600 hover:underline">
            {order.orderNumber}
          </Link>
          <p className="text-xs text-ocean-900/55">{formatDateTime(order.placedAt, locale)}</p>
        </div>
      ),
    },
    {
      key: "customer",
      header: t("orders.colCustomer"),
      cell: (order) => (
        <div>
          <p>{order.customerName}</p>
          <p className="text-xs text-ocean-900/55">{order.locale.toUpperCase()}</p>
        </div>
      ),
    },
    {
      key: "property",
      header: t("orders.colProperty"),
      hideBelow: "lg",
      cell: (order) => (
        <div>
          <p>{order.propertyName}</p>
          {!live && <p className="text-xs text-ocean-900/55"><ZoneLabel zone={order.zone} /></p>}
        </div>
      ),
    },
    {
      key: "delivery",
      header: t("orders.colDelivery"),
      hideBelow: "md",
      cell: (order) => (
        <div>
          <p>{formatDay(order.deliveryDate, locale)}</p>
          <p className="text-xs text-ocean-900/55">{formatTimeRange(order.deliveryWindowStart, order.deliveryWindowEnd, locale)}</p>
        </div>
      ),
    },
    { key: "total", header: t("orders.colTotal"), align: "right", cell: (order) => money(order.totalCents) },
    {
      key: "status",
      header: t("orders.colStatus"),
      cell: (order) => (
        <div className="flex flex-col items-start gap-1">
          <OrderStatusBadge status={order.status} />
          {order.pendingSubstitutions > 0 && (
            <span className="text-xs text-mango-700">{t("orders.pendingSubs", { count: order.pendingSubstitutions })}</span>
          )}
        </div>
      ),
    },
    { key: "payment", header: t("orders.colPayment"), hideBelow: "sm", cell: (order) => <PaymentStatusBadge status={order.paymentStatus} /> },
  ];

  const runJob = async () => {
    const result = await action.run(() => ordersService.runUnpaidExpiryJob());
    if (result.ok) setJobResult(result.data.expired);
  };

  return (
    <ModuleFrame
      module="orders"
      actions={
        live ? undefined : (
          <Button variant="secondary" icon="play" onClick={runJob} disabled={action.pending}>
            {t("orders.runExpiry")}
          </Button>
        )
      }
    >
      {jobResult && (
        <SimulationNotice>
          {jobResult.length === 0
            ? t("orders.expiryNone")
            : t("orders.expiryDone", { count: jobResult.length, orders: jobResult.join(", ") })}{" "}
          {t("orders.expiryNote")}
        </SimulationNotice>
      )}
      <RuleError error={action.error} />
      <Card padded={false}>
        <FilterBar>
          <SearchInput
            label={t("common.search")}
            placeholder={t("orders.searchPlaceholder")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="sm:min-w-64 sm:flex-1"
          />
          <FilterSelect label={t("orders.filterStatus")} value={status} onChange={(event) => setStatus(event.target.value)} className="sm:w-56">
            <option value="all">{`${t("orders.filterStatus")}: ${t("common.all")}`}</option>
            {ORDER_STATUSES.map((value) => (
              <option key={value} value={value}>{t(`status.order.${value}`)}</option>
            ))}
          </FilterSelect>
          <FilterSelect label={t("orders.filterPayment")} value={payment} onChange={(event) => setPayment(event.target.value)} className="sm:w-48">
            <option value="all">{`${t("orders.filterPayment")}: ${t("common.all")}`}</option>
            {PAYMENT_STATUSES.map((value) => (
              <option key={value} value={value}>{t(`status.payment.${value}`)}</option>
            ))}
          </FilterSelect>
          {!live && <FilterSelect label={t("ui.zoneFilter")} value={zone} onChange={(event) => setZone(event.target.value)} className="sm:w-44">
            <option value="all">{`${t("ui.zoneFilter")}: ${t("common.all")}`}</option>
            <option value="cancun">{t("ui.zones.cancun")}</option>
            <option value="isla_mujeres">{t("ui.zones.isla_mujeres")}</option>
          </FilterSelect>}
        </FilterBar>
        {!data ? (
          <Loading />
        ) : (
          <>
            <DataTable
              caption={t("modules.orders.title")}
              columns={columns}
              rows={rows}
              rowKey={(order) => order.id}
              empty={<EmptyState icon="search" title={t("common.noResults")} text={t("common.noResultsText")} />}
            />
            <p className="border-t border-ocean-900/[0.07] px-5 py-3 text-xs text-ocean-900/60">
              {t("ui.showing", { shown: rows.length, total: data.length })}
            </p>
          </>
        )}
      </Card>
    </ModuleFrame>
  );
}
