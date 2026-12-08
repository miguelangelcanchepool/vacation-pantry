"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useDemoSession } from "@/components/admin/demo/demo-session";
import { Badge } from "@/components/admin/ui/badge";
import { Button } from "@/components/admin/ui/button";
import { DataTable, type Column } from "@/components/admin/ui/data-table";
import { Drawer } from "@/components/admin/ui/drawer";
import { FilterSelect, SearchInput, Switch } from "@/components/admin/ui/form";
import { Card, EmptyState, Notice } from "@/components/admin/ui/layout";
import { Link } from "@/i18n/navigation";
import { formatDate, formatDateTime, formatDay } from "@/lib/admin/format";
import { can } from "@/lib/admin/permissions";
import { peopleService, useServiceAction, useServiceQuery, type CustomerRow } from "@/services/admin";
import {
  Detail,
  FilterBar,
  ImagePending,
  Loading,
  ModuleFrame,
  OrderStatusBadge,
  PaymentStatusBadge,
  Pending,
  RuleError,
  useLocalized,
  useMoney,
  ZoneLabel,
} from "./shared";

export function CustomersView() {
  const t = useTranslations("Admin");
  const locale = useLocale();
  const money = useMoney();
  const { data } = useServiceQuery(() => peopleService.listCustomers());
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = data?.find((row) => row.id === selectedId) ?? null;
  const q = query.trim().toLowerCase();
  const rows = (data ?? []).filter((row) => !q || [row.fullName, row.email, row.phone].some((value) => value.toLowerCase().includes(q)));

  const columns: Column<CustomerRow>[] = [
    {
      key: "name",
      header: t("customers.colName"),
      cell: (row) => (
        <div>
          <button type="button" onClick={() => setSelectedId(row.id)} className="font-semibold text-ocean-950 hover:text-lagoon-600 hover:underline">{row.fullName}</button>
          <p className="text-xs text-ocean-900/55">{row.email}</p>
        </div>
      ),
    },
    { key: "phone", header: t("customers.colPhone"), hideBelow: "md", cell: (row) => row.phone },
    { key: "locale", header: t("customers.colLocale"), hideBelow: "lg", cell: (row) => row.preferredLocale.toUpperCase() },
    { key: "orders", header: t("customers.colOrders"), align: "right", cell: (row) => row.orderCount },
    { key: "paid", header: t("customers.colPaid"), align: "right", hideBelow: "sm", cell: (row) => money(row.paidCents) },
    { key: "last", header: t("customers.colLast"), hideBelow: "lg", cell: (row) => (row.lastOrderAt ? formatDate(row.lastOrderAt, locale) : "—") },
  ];

  return (
    <ModuleFrame module="customers" notice={<Notice>{t("customers.note")}</Notice>}>
      <Card padded={false}>
        <FilterBar>
          <SearchInput label={t("common.search")} placeholder={t("customers.searchPlaceholder")} value={query} onChange={(event) => setQuery(event.target.value)} className="sm:max-w-md sm:flex-1" />
        </FilterBar>
        {!data ? <Loading /> : (
          <DataTable caption={t("modules.customers.title")} columns={columns} rows={rows} rowKey={(row) => row.id}
            empty={<EmptyState icon="search" title={t("common.noResults")} text={t("common.noResultsText")} />} />
        )}
      </Card>
      {selected && (
        <Drawer open onClose={() => setSelectedId(null)} title={selected.fullName} closeLabel={t("common.close")}>
          <div className="space-y-6">
            <dl className="grid grid-cols-2 gap-4">
              <Detail label={t("customers.email")}>{selected.email}</Detail>
              <Detail label={t("customers.colPhone")}>{selected.phone}</Detail>
              <Detail label={t("customers.colLocale")}>{selected.preferredLocale.toUpperCase()}</Detail>
              <Detail label={t("customers.marketing")}>{selected.marketingOptIn ? t("ui.yes") : t("ui.no")}</Detail>
              <Detail label={t("customers.since")}>{formatDate(selected.createdAt, locale)}</Detail>
              <Detail label={t("customers.colPaid")}>{money(selected.paidCents)}</Detail>
            </dl>
            <section>
              <h3 className="text-sm font-semibold">{t("customers.orders")}</h3>
              <ul className="mt-2 space-y-2">
                {selected.orders.map((order) => (
                  <li key={order.id} className="rounded-xl bg-shell-50 px-3.5 py-2.5 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Link href={`/admin/orders/${order.orderNumber}`} className="font-semibold hover:text-lagoon-600 hover:underline">{order.orderNumber}</Link>
                      <span className="tabular-nums">{money(order.totalCents)}</span>
                    </div>
                    <p className="text-xs text-ocean-900/60">{order.propertyName} · {formatDay(order.deliveryDate, locale)}</p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5"><OrderStatusBadge status={order.status} /><PaymentStatusBadge status={order.paymentStatus} /></div>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </Drawer>
      )}
    </ModuleFrame>
  );
}

export function DirectoryView() {
  const t = useTranslations("Admin");
  const locale = useLocale();
  const { role } = useDemoSession();
  const { data } = useServiceQuery(() => peopleService.listDirectory());
  const action = useServiceAction();
  const [zone, setZone] = useState("all");
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const rows = (data ?? []).filter((row) => (zone === "all" || row.zone === zone) && (!q || [row.name, row.address].some((value) => value.toLowerCase().includes(q))));

  return (
    <ModuleFrame module="directory" notice={<Notice tone="warning">{t("modules.directory.notice")} {t("directory.permissionNote")}</Notice>}>
      <RuleError error={action.error} />
      <Card padded={false}>
        <FilterBar>
          <SearchInput label={t("common.search")} placeholder={t("directory.searchPlaceholder")} value={query} onChange={(event) => setQuery(event.target.value)} className="sm:max-w-md sm:flex-1" />
          <FilterSelect label={t("ui.zoneFilter")} value={zone} onChange={(event) => setZone(event.target.value)} className="sm:w-48">
            <option value="all">{`${t("ui.zoneFilter")}: ${t("common.all")}`}</option>
            <option value="cancun">{t("ui.zones.cancun")}</option>
            <option value="isla_mujeres">{t("ui.zones.isla_mujeres")}</option>
          </FilterSelect>
        </FilterBar>
        {!data ? <Loading /> : rows.length === 0 ? <EmptyState icon="search" title={t("common.noResults")} /> : (
          <ul className="grid gap-4 p-5 lg:grid-cols-2">
            {rows.map((row) => (
              <li key={row.id} className={`rounded-2xl border border-ocean-900/10 p-4 ${row.isActive ? "" : "bg-shell-50 opacity-75"}`}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-ocean-950">{row.name}</p>
                    <p className="text-xs text-ocean-900/60"><ZoneLabel zone={row.zone} /> · {row.address}</p>
                  </div>
                  <Switch hideLabel label={t("catalog.activeLabel", { name: row.name })} checked={row.isActive} disabled={!can(role, "orders.operate")}
                    onChange={(value) => action.run(() => peopleService.setDirectoryActive(row.id, value))} />
                </div>
                <dl className="mt-3 grid gap-3 sm:grid-cols-2">
                  <Detail label={t("directory.access")}>{row.accessNotes ?? <Pending>{t("ui.notSet")}</Pending>}</Detail>
                  <Detail label={t("directory.contact")}>{row.contactName ? `${row.contactName} · ${row.contactPhone ?? ""}` : <Pending>{t("ui.notSet")}</Pending>}</Detail>
                  <Detail label={t("directory.hours")}>{row.receptionHours ?? <Pending>{t("ui.notSet")}</Pending>}</Detail>
                  <Detail label={t("directory.upcoming")}>
                    {row.upcomingOrders.length === 0 ? "—" : (
                      <span className="flex flex-wrap gap-x-2 gap-y-1">
                        {row.upcomingOrders.map((order) => (
                          <Link key={order.orderNumber} href={`/admin/orders/${order.orderNumber}`} className="font-semibold text-lagoon-600 hover:underline">
                            {order.orderNumber} ({formatDay(order.deliveryDate, locale)})
                          </Link>
                        ))}
                      </span>
                    )}
                  </Detail>
                </dl>
                {row.notes && <p className="mt-3 text-xs text-ocean-900/60">{row.notes}</p>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </ModuleFrame>
  );
}

export function VillasView() {
  const t = useTranslations("Admin");
  const locale = useLocale();
  const text = useLocalized();
  const { role } = useDemoSession();
  const { data } = useServiceQuery(() => peopleService.listVillas());
  const action = useServiceAction();
  const editable = can(role, "villas.write");

  return (
    <ModuleFrame module="villas" notice={<Notice>{t("villas.note")}</Notice>}>
      <RuleError error={action.error} />
      <Card padded={false}>
        {!data ? <Loading /> : (
          <ul className="divide-y divide-ocean-900/[0.07]">
            {data.map((villa, index) => (
              <li key={villa.id} className="flex flex-wrap items-center gap-4 px-5 py-4">
                <ImagePending label={t("ui.photoPending")} className="h-14 w-20" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-ocean-950">{villa.name}</p>
                    <Badge tone={villa.isPublished ? "success" : "neutral"}>{villa.isPublished ? t("villas.published") : t("villas.hidden")}</Badge>
                    <Badge tone="warning">{t("villas.sample")}</Badge>
                  </div>
                  <p className="text-xs text-ocean-900/60">{text(villa.location)}</p>
                  <p className="text-xs text-ocean-900/50">
                    {villa.websiteUrl ?? t("villas.noWebsite")} · {t("villas.updated", { time: formatDateTime(villa.updatedAt, locale) })}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button size="sm" variant="ghost" icon="chevronUp" disabled={!editable || index === 0} onClick={() => action.run(() => peopleService.moveVilla(villa.id, -1))}>
                    <span className="sr-only">{t("villas.moveUp", { name: villa.name })}</span>
                  </Button>
                  <Button size="sm" variant="ghost" icon="chevronDown" disabled={!editable || index === data.length - 1} onClick={() => action.run(() => peopleService.moveVilla(villa.id, 1))}>
                    <span className="sr-only">{t("villas.moveDown", { name: villa.name })}</span>
                  </Button>
                  <Switch hideLabel label={t("villas.publishLabel", { name: villa.name })} checked={villa.isPublished} disabled={!editable}
                    onChange={(value) => action.run(() => peopleService.setVillaPublished(villa.id, value))} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </ModuleFrame>
  );
}
