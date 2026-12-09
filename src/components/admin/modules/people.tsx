"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useAdminCan, useAdminRuntime } from "@/components/admin/runtime";
import { Badge } from "@/components/admin/ui/badge";
import { Button } from "@/components/admin/ui/button";
import { DataTable, type Column } from "@/components/admin/ui/data-table";
import { Drawer } from "@/components/admin/ui/drawer";
import { FilterSelect, SearchInput, Switch, TextareaField, TextField } from "@/components/admin/ui/form";
import { Card, EmptyState, Notice } from "@/components/admin/ui/layout";
import { Link } from "@/i18n/navigation";
import { formatDate, formatDateTime, formatDay } from "@/lib/admin/format";
import { catalogImages, peopleService, useServiceAction, useServiceQuery, type CustomerRow, type PartnerVilla } from "@/services/admin";
import { CatalogImage } from "./catalog";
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
  const adminCan = useAdminCan();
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
                  <Switch hideLabel label={t("catalog.activeLabel", { name: row.name })} checked={row.isActive} disabled={!adminCan("orders.operate")}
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
  const live = useAdminRuntime().mode === "supabase";
  const adminCan = useAdminCan();
  const { data, error } = useServiceQuery(() => peopleService.listVillas());
  const action = useServiceAction();
  // En modo Supabase manda el permiso real de la sesión, no el rol de la demostración.
  const editable = adminCan("villas.write");
  /** "new" = alta; un id = edición. */
  const [editing, setEditing] = useState<string | null>(null);
  const selected = editing && editing !== "new" ? (data?.find((villa) => villa.id === editing) ?? null) : null;

  return (
    <ModuleFrame
      module="villas"
      notice={<Notice>{t("villas.note")}</Notice>}
      actions={live && editable && <Button icon="plus" onClick={() => setEditing("new")}>{t("villas.new")}</Button>}
    >
      <RuleError error={editing ? null : (action.error ?? error)} />
      <Card padded={false}>
        {!data ? <Loading /> : data.length === 0 ? (
          <EmptyState icon="villas" title={t("villas.empty")} text={t("villas.emptyText")} />
        ) : (
          <ul className="divide-y divide-ocean-900/[0.07]">
            {data.map((villa, index) => (
              <li key={villa.id} className="flex flex-wrap items-center gap-4 px-5 py-4">
                {live ? (
                  <CatalogImage path={villa.imagePath} alt={text(villa.imageAlt)} className="h-14 w-20" />
                ) : (
                  <ImagePending label={t("ui.photoPending")} className="h-14 w-20" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {live && editable ? (
                      <button type="button" onClick={() => setEditing(villa.id)} className="text-left font-semibold text-ocean-950 hover:text-lagoon-600 hover:underline">
                        {villa.name}
                      </button>
                    ) : (
                      <p className="font-semibold text-ocean-950">{villa.name}</p>
                    )}
                    <Badge tone={villa.isPublished ? "success" : "neutral"}>{villa.isPublished ? t("villas.published") : t("villas.hidden")}</Badge>
                    {!live && <Badge tone="warning">{t("villas.sample")}</Badge>}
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
      {live && editing === "new" && <VillaEditor key="new" villa={null} onClose={() => setEditing(null)} />}
      {live && selected && <VillaEditor key={selected.id} villa={selected} onClose={() => setEditing(null)} />}
    </ModuleFrame>
  );
}

/** Alta y edición de una villa con su foto (bucket catalog, carpeta villas/). */
function VillaEditor({ villa, onClose }: { villa: PartnerVilla | null; onClose: () => void }) {
  const t = useTranslations("Admin");
  const action = useServiceAction();
  const [villaId] = useState(() => villa?.id ?? crypto.randomUUID());
  const [form, setForm] = useState({
    name: villa?.name ?? "",
    locationEs: villa?.location.es ?? "",
    locationEn: villa?.location.en ?? "",
    descriptionEs: villa?.description?.es ?? "",
    descriptionEn: villa?.description?.en ?? "",
    websiteUrl: villa?.websiteUrl ?? "",
    altEs: villa?.imageAlt.es ?? "",
    altEn: villa?.imageAlt.en ?? "",
  });
  const [imagePath, setImagePath] = useState<string | null>(villa?.imagePath ?? null);
  const [uploaded, setUploaded] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) => setForm({ ...form, [key]: event.target.value });

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    const result = await action.run(() => catalogImages.uploadCatalogImage("villas", villaId, file));
    setUploading(false);
    if (result.ok) {
      if (uploaded) void catalogImages.discardCatalogUpload(uploaded);
      setUploaded(result.data.storagePath);
      setImagePath(result.data.storagePath);
    }
  };

  const close = () => {
    if (uploaded) void catalogImages.discardCatalogUpload(uploaded);
    onClose();
  };

  const save = async () => {
    if (!imagePath) return;
    const result = await action.run(() =>
      peopleService.saveVilla(villaId, villa === null, {
        name: form.name,
        location: { es: form.locationEs, en: form.locationEn },
        description: { es: form.descriptionEs, en: form.descriptionEn },
        websiteUrl: form.websiteUrl,
        imagePath,
        imageAlt: { es: form.altEs, en: form.altEn },
      }),
    );
    if (result.ok) {
      setUploaded(null);
      onClose();
    }
  };

  const remove = async () => {
    if (!villa || !window.confirm(t("villas.removeConfirm", { name: villa.name }))) return;
    const result = await action.run(() => peopleService.removeVilla(villa.id));
    if (result.ok) onClose();
  };

  return (
    <Drawer
      open
      onClose={close}
      title={villa ? t("villas.edit", { name: villa.name }) : t("villas.new")}
      closeLabel={t("common.close")}
      footer={
        <div className="flex flex-wrap justify-between gap-2">
          {villa ? <Button variant="danger" disabled={action.pending} onClick={remove}>{t("villas.remove")}</Button> : <span />}
          <div className="flex gap-2">
            <Button variant="secondary" onClick={close}>{t("common.cancel")}</Button>
            <Button disabled={action.pending || uploading || !imagePath} onClick={save}>{t("common.save")}</Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        <RuleError error={action.error} />
        <TextField label={t("villas.name")} required value={form.name} onChange={set("name")} maxLength={120} />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label={t("villas.locationEs")} required value={form.locationEs} onChange={set("locationEs")} />
          <TextField label={t("villas.locationEn")} required value={form.locationEn} onChange={set("locationEn")} />
        </div>
        <TextareaField label={t("villas.descriptionEs")} value={form.descriptionEs} onChange={set("descriptionEs")} rows={3} />
        <TextareaField label={t("villas.descriptionEn")} value={form.descriptionEn} onChange={set("descriptionEn")} rows={3} />
        <TextField label={t("villas.website")} hint={t("villas.websiteHint")} type="url" value={form.websiteUrl} onChange={set("websiteUrl")} placeholder="https://" />
        <div className="space-y-2">
          <p className="text-sm font-medium">{t("villas.photo")}</p>
          <CatalogImage path={imagePath} alt={form.altEs || form.name} className="h-32 w-48" />
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-ocean-900/15 px-4 py-2 text-sm font-medium hover:bg-ocean-900/[0.04]">
            <input type="file" accept={catalogImages.CATALOG_IMAGE_ACCEPT} className="sr-only" disabled={uploading} onChange={(event) => upload(event.target.files?.[0])} />
            {uploading ? t("villas.uploading") : imagePath ? t("villas.replacePhoto") : t("villas.choosePhoto")}
          </label>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label={t("villas.altEs")} required value={form.altEs} onChange={set("altEs")} />
          <TextField label={t("villas.altEn")} required value={form.altEn} onChange={set("altEn")} />
        </div>
      </div>
    </Drawer>
  );
}
