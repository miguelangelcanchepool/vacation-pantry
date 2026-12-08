"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useDemoSession } from "@/components/admin/demo/demo-session";
import { Badge } from "@/components/admin/ui/badge";
import { Button } from "@/components/admin/ui/button";
import { DataTable, type Column } from "@/components/admin/ui/data-table";
import { Drawer } from "@/components/admin/ui/drawer";
import { FilterSelect, SearchInput, SelectField, Switch, TextField } from "@/components/admin/ui/form";
import { Card, EmptyState, Notice } from "@/components/admin/ui/layout";
import { formatDateTime } from "@/lib/admin/format";
import { can } from "@/lib/admin/permissions";
import { catalogService, useServiceAction, useServiceQuery, type ProductAvailability, type ProductRow } from "@/services/admin";
import { Detail, FilterBar, ImagePending, Loading, ModuleFrame, Pending, RuleError, useLocalized, useMoney } from "./shared";

const AVAILABILITY: ProductAvailability[] = ["available", "unavailable", "discontinued"];
const AVAILABILITY_TONE = { available: "success", unavailable: "warning", discontinued: "neutral" } as const;

export function ProductsView() {
  const t = useTranslations("Admin");
  const money = useMoney();
  const text = useLocalized();
  const { role } = useDemoSession();
  const { data } = useServiceQuery(() => catalogService.listProducts());
  const { data: categories } = useServiceQuery(() => catalogService.listCategories());
  const action = useServiceAction();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [availability, setAvailability] = useState("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = data?.find((row) => row.id === selectedId) ?? null;

  const q = query.trim().toLowerCase();
  const rows = (data ?? []).filter(
    (row) =>
      (category === "all" || row.parentCategory?.id === category) &&
      (availability === "all" || row.availability === availability) &&
      (!q || [row.name.es, row.name.en, row.slug].some((value) => value.toLowerCase().includes(q))),
  );

  const columns: Column<ProductRow>[] = [
    {
      key: "name",
      header: t("catalog.colProduct"),
      cell: (row) => (
        <div className="flex items-center gap-3">
          <ImagePending label={t("ui.photoPending")} />
          <div>
            <button type="button" onClick={() => setSelectedId(row.id)} className="text-left font-semibold text-ocean-950 hover:text-lagoon-600 hover:underline">
              {text(row.name)}
            </button>
            <p className="text-xs text-ocean-900/55">{text(row.unitLabel)}</p>
          </div>
        </div>
      ),
    },
    {
      key: "category",
      header: t("catalog.colCategory"),
      hideBelow: "md",
      cell: (row) => (
        <div>
          <p>{text(row.parentCategory?.name)}</p>
          {row.category?.parentId && <p className="text-xs text-ocean-900/55">{text(row.category.name)}</p>}
        </div>
      ),
    },
    { key: "price", header: t("catalog.colPrice"), align: "right", cell: (row) => money(row.priceCents) },
    { key: "availability", header: t("catalog.colAvailability"), cell: (row) => <Badge tone={AVAILABILITY_TONE[row.availability]}>{t(`catalog.availability.${row.availability}`)}</Badge> },
    {
      key: "active",
      header: t("catalog.colActive"),
      cell: (row) => (
        <Switch hideLabel label={t("catalog.activeLabel", { name: text(row.name) })} checked={row.isActive} disabled={!can(role, "catalog.write")}
          onChange={(value) => action.run(() => catalogService.setProductActive(row.id, value))} />
      ),
    },
  ];

  return (
    <ModuleFrame module="products" notice={<Notice>{t("catalog.productsNote")}</Notice>}>
      <RuleError error={selected ? null : action.error} />
      <Card padded={false}>
        <FilterBar>
          <SearchInput label={t("common.search")} placeholder={t("catalog.searchPlaceholder")} value={query} onChange={(event) => setQuery(event.target.value)} className="sm:min-w-64 sm:flex-1" />
          <FilterSelect label={t("catalog.colCategory")} value={category} onChange={(event) => setCategory(event.target.value)} className="sm:w-56">
            <option value="all">{`${t("catalog.colCategory")}: ${t("common.all")}`}</option>
            {(categories ?? []).map((item) => <option key={item.id} value={item.id}>{text(item.name)}</option>)}
          </FilterSelect>
          <FilterSelect label={t("catalog.colAvailability")} value={availability} onChange={(event) => setAvailability(event.target.value)} className="sm:w-52">
            <option value="all">{`${t("catalog.colAvailability")}: ${t("common.all")}`}</option>
            {AVAILABILITY.map((value) => <option key={value} value={value}>{t(`catalog.availability.${value}`)}</option>)}
          </FilterSelect>
        </FilterBar>
        {!data ? (
          <Loading />
        ) : (
          <>
            <DataTable caption={t("modules.products.title")} columns={columns} rows={rows} rowKey={(row) => row.id}
              empty={<EmptyState icon="search" title={t("common.noResults")} text={t("common.noResultsText")} />} />
            <p className="border-t border-ocean-900/[0.07] px-5 py-3 text-xs text-ocean-900/60">{t("ui.showing", { shown: rows.length, total: data.length })}</p>
          </>
        )}
      </Card>
      {selected && <ProductDrawer product={selected} onClose={() => { setSelectedId(null); action.clearError(); }} />}
    </ModuleFrame>
  );
}

function ProductDrawer({ product, onClose }: { product: ProductRow; onClose: () => void }) {
  const t = useTranslations("Admin");
  const locale = useLocale();
  const money = useMoney();
  const text = useLocalized();
  const { role } = useDemoSession();
  const action = useServiceAction();
  const [price, setPrice] = useState((product.priceCents / 100).toFixed(2));

  return (
    <Drawer open onClose={onClose} title={text(product.name)} closeLabel={t("common.close")}>
      <div className="space-y-6">
        <div className="flex aspect-[4/3] flex-col items-center justify-center rounded-2xl border-2 border-dashed border-ocean-900/15 bg-shell-50 text-center text-ocean-900/50">
          <ImagePending label={t("ui.photoPending")} className="size-12 border-0 bg-transparent" />
          <p className="mt-1 px-6 text-xs font-medium">{t("ui.photoPendingText")}</p>
        </div>
        <dl className="grid grid-cols-2 gap-4">
          <Detail label={t("catalog.nameEs")}>{product.name.es}</Detail>
          <Detail label={t("catalog.nameEn")}>{product.name.en}</Detail>
          <Detail label={t("catalog.unitEs")}>{product.unitLabel.es}</Detail>
          <Detail label={t("catalog.unitEn")}>{product.unitLabel.en}</Detail>
          <Detail label={t("catalog.colCategory")}>{text(product.parentCategory?.name)}{product.category?.parentId && ` › ${text(product.category.name)}`}</Detail>
          <Detail label={t("catalog.sku")}>{product.sku ?? <Pending>{t("ui.notSet")}</Pending>}</Detail>
          <Detail label={t("catalog.taxProfile")}><Pending>{product.taxProfile?.nameEs ?? "—"}</Pending></Detail>
          <Detail label={t("catalog.updatedAt")}>{formatDateTime(product.updatedAt, locale)}</Detail>
        </dl>

        <section className="space-y-3 rounded-xl border border-ocean-900/10 p-4">
          <h3 className="text-sm font-semibold">{t("catalog.priceTitle")}</h3>
          <p className="text-xs text-ocean-900/60">{t("catalog.priceHint", { price: money(product.priceCents) })}</p>
          <TextField label={t("catalog.colPrice")} inputMode="decimal" value={price} onChange={(event) => setPrice(event.target.value)} disabled={!can(role, "prices.write")} />
          <Button variant="secondary" disabled={!can(role, "prices.write") || action.pending}
            onClick={() => action.run(() => catalogService.updateProductPrice(product.id, Math.round(Number(price.replace(",", ".")) * 100)))}>
            {t("catalog.updatePrice")}
          </Button>
        </section>

        <section className="space-y-3 rounded-xl border border-ocean-900/10 p-4">
          <SelectField label={t("catalog.colAvailability")} value={product.availability} disabled={!can(role, "catalog.write")}
            hint={t("catalog.availabilityHint")}
            onChange={(event) => action.run(() => catalogService.setProductAvailability(product.id, event.target.value as ProductAvailability))}>
            {AVAILABILITY.map((value) => <option key={value} value={value}>{t(`catalog.availability.${value}`)}</option>)}
          </SelectField>
          <Switch label={t("catalog.colActive")} hint={t("catalog.activeHint")} checked={product.isActive} disabled={!can(role, "catalog.write")}
            onChange={(value) => action.run(() => catalogService.setProductActive(product.id, value))} />
        </section>
        <RuleError error={action.error} />
      </div>
    </Drawer>
  );
}

export function CategoriesView() {
  const t = useTranslations("Admin");
  const text = useLocalized();
  const { role } = useDemoSession();
  const { data } = useServiceQuery(() => catalogService.listCategories());
  const action = useServiceAction();

  const row = (category: { id: string; name: { es: string; en: string }; slug: string; isActive: boolean; productCount: number }, child = false) => (
    <li key={category.id} className={`flex items-center gap-3 py-3 pr-5 ${child ? "pl-12" : "pl-5"}`}>
      <ImagePending label={t("ui.photoPending")} className={child ? "size-8" : "size-10"} />
      <div className="min-w-0 flex-1">
        <p className={`text-sm ${child ? "" : "font-semibold"} text-ocean-950`}>{text(category.name)}</p>
        <p className="text-xs text-ocean-900/55">/{category.slug} · {t("catalog.productCount", { count: category.productCount })}</p>
      </div>
      {child && <Badge tone="neutral">{t("catalog.subcategory")}</Badge>}
      <Switch hideLabel label={t("catalog.activeLabel", { name: text(category.name) })} checked={category.isActive} disabled={!can(role, "catalog.write")}
        onChange={(value) => action.run(() => catalogService.setCategoryActive(category.id, value))} />
    </li>
  );

  return (
    <ModuleFrame module="categories" notice={<Notice>{t("catalog.categoriesNote")}</Notice>}>
      <RuleError error={action.error} />
      <Card padded={false}>
        {!data ? <Loading /> : (
          <ul className="divide-y divide-ocean-900/[0.07]">
            {data.map((category) => (
              <li key={category.id}>
                <ul className="divide-y divide-ocean-900/[0.05]">
                  {row(category)}
                  {category.children.map((child) => row(child, true))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </ModuleFrame>
  );
}
