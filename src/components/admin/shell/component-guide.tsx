"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { recordDemoChange } from "@/components/admin/demo/demo-session";
import { Badge } from "@/components/admin/ui/badge";
import { Button } from "@/components/admin/ui/button";
import { DataTable, Pagination, type Column } from "@/components/admin/ui/data-table";
import { Drawer } from "@/components/admin/ui/drawer";
import { FilterSelect, SearchInput, SelectField, Switch, TextareaField, TextField } from "@/components/admin/ui/form";
import { Icon } from "@/components/admin/ui/icon";
import { Card, EmptyState, PageHeader, StatCard } from "@/components/admin/ui/layout";
import { Tabs } from "@/components/admin/ui/tabs";
import { formatCents, formatDate } from "@/lib/admin/format";
import {
  ORDER_STATUS_TONE,
  ORDER_STATUSES,
  PAYMENT_STATUS_TONE,
  PAYMENT_STATUSES,
  type OrderStatus,
  type PaymentStatus,
} from "@/lib/admin/statuses";

/** Filas FICTICIAS solo para mostrar la tabla. No son pedidos reales. */
type SampleRow = {
  number: string;
  customer: string;
  zone: "cancun" | "isla";
  delivery: string;
  totalCents: number;
  status: OrderStatus;
  payment: PaymentStatus;
};

const SAMPLE_ROWS: SampleRow[] = [
  { number: "VP-DEMO-001", customer: "Cliente de ejemplo A", zone: "isla", delivery: "2026-12-18T15:00:00Z", totalCents: 184500, status: "payment_confirmed", payment: "approved" },
  { number: "VP-DEMO-002", customer: "Cliente de ejemplo B", zone: "cancun", delivery: "2026-12-19T19:00:00Z", totalCents: 96200, status: "pending_payment", payment: "pending" },
  { number: "VP-DEMO-003", customer: "Cliente de ejemplo C", zone: "isla", delivery: "2026-12-20T15:00:00Z", totalCents: 231000, status: "awaiting_substitution_approval", payment: "approved" },
  { number: "VP-DEMO-004", customer: "Cliente de ejemplo D", zone: "cancun", delivery: "2026-12-17T21:00:00Z", totalCents: 58900, status: "delivered", payment: "partially_refunded" },
];

/** Guía visual de los componentes del portal (Etapa 2). Datos ficticios. */
export function ComponentGuide() {
  const t = useTranslations("Admin");
  const locale = useLocale();
  const [query, setQuery] = useState("");
  const [zone, setZone] = useState("all");
  const [panelOpen, setPanelOpen] = useState(false);
  const [active, setActive] = useState(true);
  const [name, setName] = useState("");
  const [touched, setTouched] = useState(false);

  const zoneLabel = (value: SampleRow["zone"]) => t(value === "cancun" ? "guide.zoneCancun" : "guide.zoneIsla");
  const normalized = query.trim().toLowerCase();
  const rows = SAMPLE_ROWS.filter(
    (row) =>
      (zone === "all" || row.zone === zone) &&
      (!normalized || row.number.toLowerCase().includes(normalized) || row.customer.toLowerCase().includes(normalized)),
  );

  const columns: Column<SampleRow>[] = [
    { key: "number", header: t("guide.colOrder"), cell: (row) => <span className="font-semibold">{row.number}</span> },
    { key: "customer", header: t("guide.colCustomer"), cell: (row) => row.customer },
    { key: "zone", header: t("guide.colZone"), cell: (row) => zoneLabel(row.zone), hideBelow: "md" },
    { key: "delivery", header: t("guide.colDelivery"), cell: (row) => formatDate(row.delivery, locale), hideBelow: "sm" },
    { key: "total", header: t("guide.colTotal"), cell: (row) => formatCents(row.totalCents, locale), align: "right" },
    { key: "status", header: t("guide.colStatus"), cell: (row) => <Badge tone={ORDER_STATUS_TONE[row.status]}>{t(`status.order.${row.status}`)}</Badge> },
    { key: "payment", header: t("guide.colPayment"), cell: (row) => <Badge tone={PAYMENT_STATUS_TONE[row.payment]}>{t(`status.payment.${row.payment}`)}</Badge>, hideBelow: "lg" },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={<Badge tone="warning">{t("demo.badge")}</Badge>}
        title={t("guide.title")}
        description={t("guide.description")}
      />

      <Card title={t("guide.stats")}>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label={t("guide.statSales")} value={formatCents(1845000, locale)} hint={t("guide.statHint")} icon="payments" />
          <StatCard label={t("guide.statOrders")} value="24" hint={t("guide.statHint")} icon="orders" />
          <StatCard label={t("guide.statDeliveries")} value="7" hint={t("guide.statHint")} icon="deliveries" />
          <StatCard label={t("guide.statPending")} value="3" hint={t("guide.statHint")} icon="clock" />
        </div>
      </Card>

      <Card title={t("guide.table")} padded={false}>
        <div className="flex flex-col gap-3 border-b border-ocean-900/[0.07] px-5 py-4 sm:flex-row">
          <SearchInput
            label={t("common.search")}
            placeholder={t("guide.searchPlaceholder")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="sm:max-w-sm sm:flex-1"
          />
          <FilterSelect label={t("guide.zoneFilter")} value={zone} onChange={(event) => setZone(event.target.value)} className="sm:w-48">
            <option value="all">{`${t("guide.zoneFilter")}: ${t("common.all")}`}</option>
            <option value="cancun">{t("guide.zoneCancun")}</option>
            <option value="isla">{t("guide.zoneIsla")}</option>
          </FilterSelect>
        </div>
        <DataTable
          caption={t("guide.tableCaption")}
          columns={columns}
          rows={rows}
          rowKey={(row) => row.number}
          empty={<EmptyState icon="search" title={t("common.noResults")} text={t("common.noResultsText")} />}
        />
        <Pagination
          label={t("common.pageOf", { page: 1, total: 1 })}
          previousLabel={t("common.previous")}
          nextLabel={t("common.next")}
          page={1}
          totalPages={1}
          onPage={() => {}}
        />
      </Card>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card title={t("guide.buttons")}>
          <div className="flex flex-wrap gap-3">
            <Button icon="plus">{t("guide.primary")}</Button>
            <Button variant="secondary" icon="edit">{t("guide.secondary")}</Button>
            <Button variant="ghost">{t("guide.ghost")}</Button>
            <Button variant="danger">{t("guide.danger")}</Button>
            <Button disabled>{t("guide.disabled")}</Button>
          </div>
        </Card>

        <Card title={t("guide.statuses")}>
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.1em] text-ocean-900/50">{t("guide.orderStatuses")}</p>
          <div className="flex flex-wrap gap-2">
            {ORDER_STATUSES.map((status) => (
              <Badge key={status} tone={ORDER_STATUS_TONE[status]}>{t(`status.order.${status}`)}</Badge>
            ))}
          </div>
          <p className="mb-2 mt-5 text-xs font-semibold uppercase tracking-[0.1em] text-ocean-900/50">{t("guide.paymentStatuses")}</p>
          <div className="flex flex-wrap gap-2">
            {PAYMENT_STATUSES.map((status) => (
              <Badge key={status} tone={PAYMENT_STATUS_TONE[status]}>{t(`status.payment.${status}`)}</Badge>
            ))}
          </div>
        </Card>
      </div>

      <Card title={t("guide.forms")}>
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            setTouched(true);
          }}
          className="grid gap-6 lg:grid-cols-[1fr_220px]"
        >
          <div className="grid gap-5 sm:grid-cols-2">
            <TextField
              label={t("guide.fieldName")}
              hint={t("guide.fieldNameHint")}
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
              error={touched && !name.trim() ? t("guide.fieldError") : undefined}
            />
            <TextField label={t("guide.fieldNameEn")} requirementLabel={t("common.optional")} />
            <SelectField label={t("guide.fieldCategory")} defaultValue="beverages">
              <option value="beverages">Beverages · Bebidas</option>
              <option value="pantry">Pantry Essentials · Despensa</option>
            </SelectField>
            <TextField label={t("guide.fieldPrice")} inputMode="decimal" placeholder="0.00" />
            <div className="sm:col-span-2">
              <TextareaField label={t("guide.fieldNotes")} requirementLabel={t("common.optional")} />
            </div>
            <div className="sm:col-span-2 rounded-xl border border-ocean-900/10 p-4">
              <Switch label={t("guide.fieldActive")} hint={t("guide.fieldActiveHint")} checked={active} onChange={setActive} />
            </div>
            <div className="flex gap-2 sm:col-span-2">
              <Button type="submit">{t("common.save")}</Button>
              <Button variant="secondary" onClick={() => { setName(""); setTouched(false); }}>{t("common.cancel")}</Button>
            </div>
          </div>
          <div>
            <p className="mb-1.5 text-sm font-medium text-ocean-950">{t("guide.imageSlot")}</p>
            <div className="flex aspect-square flex-col items-center justify-center rounded-2xl border-2 border-dashed border-ocean-900/15 bg-shell-50 text-center text-ocean-900/50">
              <Icon name="image" className="size-8" />
              <p className="mt-2 px-4 text-xs font-medium">{t("guide.imageSlotText")}</p>
            </div>
          </div>
        </form>
      </Card>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card title={t("guide.tabs")}>
          <Tabs
            label={t("guide.tabs")}
            tabs={[
              { id: "summary", label: t("guide.tabSummary"), content: <p className="text-sm text-ocean-900/70">{t("guide.tabSummaryText")}</p> },
              { id: "items", label: t("guide.tabItems"), content: <p className="text-sm text-ocean-900/70">{t("guide.tabItemsText")}</p> },
              { id: "history", label: t("guide.tabHistory"), content: <p className="text-sm text-ocean-900/70">{t("guide.tabHistoryText")}</p> },
            ]}
          />
        </Card>

        <Card title={t("guide.panel")}>
          <p className="text-sm text-ocean-900/70">{t("guide.panelText")}</p>
          <Button variant="secondary" className="mt-4" onClick={() => setPanelOpen(true)}>
            {t("guide.openPanel")}
          </Button>
          <Drawer
            open={panelOpen}
            onClose={() => setPanelOpen(false)}
            title={t("guide.panelTitle")}
            closeLabel={t("common.close")}
            footer={<Button variant="secondary" onClick={() => setPanelOpen(false)}>{t("common.close")}</Button>}
          >
            <p className="text-sm text-ocean-900/70">{t("guide.panelText")}</p>
          </Drawer>
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card title={t("guide.empty")} padded={false}>
          <EmptyState
            icon="coupons"
            title={t("guide.emptyTitle")}
            text={t("guide.emptyText")}
            action={<Button icon="plus">{t("guide.emptyAction")}</Button>}
          />
        </Card>

        <Card title={t("guide.demoChanges")}>
          <p className="text-sm text-ocean-900/70">{t("guide.demoChangesText")}</p>
          <Button variant="secondary" className="mt-4" onClick={() => recordDemoChange(t("demo.simulatedLabel"))}>
            {t("demo.simulate")}
          </Button>
        </Card>
      </div>
    </div>
  );
}
