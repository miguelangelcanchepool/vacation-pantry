"use client";

import Image from "next/image";
import { useEffect, useId, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useAdminCan, useAdminRuntime } from "@/components/admin/runtime";
import { Badge } from "@/components/admin/ui/badge";
import { Button } from "@/components/admin/ui/button";
import { DataTable, type Column } from "@/components/admin/ui/data-table";
import { Drawer } from "@/components/admin/ui/drawer";
import { FilterSelect, SearchInput, SelectField, Switch, TextareaField, TextField } from "@/components/admin/ui/form";
import { Card, EmptyState, Notice } from "@/components/admin/ui/layout";
import { formatDateTime } from "@/lib/admin/format";
import { isDemoTaxProfileCode, slugify } from "@/lib/business-rules";
import {
  catalogImages,
  catalogService,
  useServiceAction,
  useServiceQuery,
  type ActionError,
  type CategoryRow,
  type ProductRow,
} from "@/services/admin";
import { PRODUCT_HIGHLIGHTS, type Category, type Localized, type ProductAvailability, type ProductHighlight, type ProductImage } from "@/services/admin/types";
import { catalogExportFileName } from "@/lib/catalog/csv";
import { CatalogImport, downloadCsv } from "./catalog-import";
import { FilterBar, ImagePending, Loading, ModuleFrame, RuleError, useLocalized, useMoney } from "./shared";

const AVAILABILITY: ProductAvailability[] = ["available", "unavailable", "discontinued"];
const AVAILABILITY_TONE = { available: "success", unavailable: "warning", discontinued: "neutral" } as const;
const PUBLICATION_TONE = { draft: "neutral", pending_review: "warning", published: "success" } as const;

/** "89.50" o "89,50" → 8950; vacío → null; inválido → NaN. */
function parseMoney(value: string): number | null {
  const text = value.trim().replace(",", ".");
  if (!text) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return Number.NaN;
  return Math.round(Number(text) * 100);
}
const moneyInput = (cents: number | null) => (cents === null ? "" : (cents / 100).toFixed(2));
/** Entero opcional: vacío → null; inválido → NaN. */
const parseInteger = (value: string) => (value.trim() ? (/^-?\d+$/.test(value.trim()) ? Number(value.trim()) : Number.NaN) : null);

// ---------------------------------------------------------------------------
// Fotografías
// ---------------------------------------------------------------------------

export function CatalogImage({ path, alt, className }: { path: string | null; alt: string; className: string }) {
  const t = useTranslations("Admin");
  const url = path ? catalogImages.catalogImageUrl(path) : null;
  if (!url) return <ImagePending label={t("ui.photoPending")} className={className} />;
  return (
    <span className={`relative block shrink-0 overflow-hidden rounded-xl border border-ocean-900/10 bg-shell-50 ${className}`}>
      <Image src={url} alt={alt} fill unoptimized sizes="160px" className="object-cover" />
    </span>
  );
}

/** Selector de archivo + subida al bucket (o memoria en demo). */
function ImageUploader({
  folder,
  ownerId,
  disabled,
  label,
  onUploaded,
}: {
  folder: "products" | "categories";
  ownerId: string;
  disabled?: boolean;
  label: string;
  /** Registra la ruta; si devuelve error, el archivo se descarta. */
  onUploaded: (image: catalogImages.UploadedImage) => Promise<boolean>;
}) {
  const t = useTranslations("Admin");
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    const uploaded = await catalogImages.uploadCatalogImage(folder, ownerId, file);
    if (!uploaded.ok) setError(uploaded);
    else if (!(await onUploaded(uploaded.data))) await catalogImages.discardCatalogUpload(uploaded.data.storagePath);
    setBusy(false);
    if (input.current) input.current.value = "";
  };

  return (
    <div className="space-y-2">
      <label htmlFor={inputId} className="text-sm font-medium text-ocean-950">{label}</label>
      <input
        id={inputId}
        ref={input}
        type="file"
        accept={catalogImages.CATALOG_IMAGE_ACCEPT}
        disabled={disabled || busy}
        onChange={(event) => pick(event.target.files?.[0])}
        className="block w-full text-sm text-ocean-900/70 file:mr-3 file:rounded-lg file:border file:border-ocean-900/15 file:bg-white file:px-3 file:py-2 file:text-sm file:font-medium file:text-ocean-950 hover:file:bg-shell-100 disabled:opacity-50"
      />
      <p className="text-xs text-ocean-900/55">{busy ? t("catalog.images.uploading") : t("catalog.images.formatHint")}</p>
      <RuleError error={error} />
    </div>
  );
}

function ProductImages({ product, editable }: { product: ProductRow; editable: boolean }) {
  const t = useTranslations("Admin");
  const action = useServiceAction();
  const [alt, setAlt] = useState<Localized>({ es: product.name.es, en: product.name.en });

  return (
    <section className="space-y-4 rounded-xl border border-ocean-900/10 p-4">
      <div>
        <h3 className="text-sm font-semibold">{t("catalog.images.title")}</h3>
        <p className="text-xs text-ocean-900/60">{t("catalog.images.hint")}</p>
      </div>
      {product.images.length === 0 ? (
        <p className="text-sm text-ocean-900/60">{t("catalog.images.none")}</p>
      ) : (
        <ul className="space-y-3">
          {product.images.map((image) => (
            <ProductImageItem key={image.id} image={image} editable={editable} />
          ))}
        </ul>
      )}
      {editable && (
        <div className="space-y-3 border-t border-ocean-900/[0.07] pt-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField label={t("catalog.images.altEs")} required value={alt.es} onChange={(event) => setAlt({ ...alt, es: event.target.value })} />
            <TextField label={t("catalog.images.altEn")} required value={alt.en} onChange={(event) => setAlt({ ...alt, en: event.target.value })} />
          </div>
          <ImageUploader
            folder="products"
            ownerId={product.id}
            label={t("catalog.images.add")}
            disabled={!alt.es.trim() || !alt.en.trim()}
            onUploaded={async (uploaded) => {
              const result = await action.run(() =>
                catalogService.addProductImage(product.id, { storagePath: uploaded.storagePath, alt, width: uploaded.width, height: uploaded.height }),
              );
              return result.ok;
            }}
          />
          <RuleError error={action.error} />
        </div>
      )}
    </section>
  );
}

function ProductImageItem({ image, editable }: { image: ProductImage; editable: boolean }) {
  const t = useTranslations("Admin");
  const action = useServiceAction();
  const [alt, setAlt] = useState(image.alt);
  const altChanged = alt.es !== image.alt.es || alt.en !== image.alt.en;

  return (
    <li className="flex gap-3 rounded-xl border border-ocean-900/[0.07] p-3">
      <CatalogImage path={image.storagePath} alt={image.alt.es} className="size-20" />
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          {image.isPrimary ? <Badge tone="success">{t("catalog.images.primary")}</Badge> : null}
          {image.width && image.height ? <span className="text-xs text-ocean-900/55">{image.width}×{image.height}</span> : null}
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <TextField label={t("catalog.images.altEs")} value={alt.es} disabled={!editable} onChange={(event) => setAlt({ ...alt, es: event.target.value })} />
          <TextField label={t("catalog.images.altEn")} value={alt.en} disabled={!editable} onChange={(event) => setAlt({ ...alt, en: event.target.value })} />
        </div>
        {editable && (
          <div className="flex flex-wrap gap-2">
            {altChanged && (
              <Button size="sm" variant="secondary" disabled={action.pending} onClick={() => action.run(() => catalogService.updateProductImageAlt(image.id, alt))}>
                {t("catalog.images.saveAlt")}
              </Button>
            )}
            {!image.isPrimary && (
              <Button size="sm" variant="secondary" disabled={action.pending} onClick={() => action.run(() => catalogService.setPrimaryProductImage(image.id))}>
                {t("catalog.images.makePrimary")}
              </Button>
            )}
            <Button size="sm" variant="danger" disabled={action.pending} onClick={() => action.run(() => catalogService.removeProductImage(image.id))}>
              {t("catalog.images.remove")}
            </Button>
          </div>
        )}
        <RuleError error={action.error} />
      </div>
    </li>
  );
}

// ---------------------------------------------------------------------------
// Productos
// ---------------------------------------------------------------------------

/**
 * Confirmación visible tras guardar (el editor ya se cerró). Desaparece sola;
 * `role="status"` la anuncia a lectores de pantalla.
 */
function useSavedToast() {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => setShown(0), 4000);
    return () => clearTimeout(timer);
  }, [shown]);
  return { show: () => setShown(Date.now()), shown: shown > 0 };
}

function SavedToast({ shown }: { shown: boolean }) {
  const t = useTranslations("Admin");
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-6 z-[60] flex justify-center px-4">
      {shown && (
        <p className="rounded-xl border border-palm-700/25 bg-white px-4 py-3 text-sm font-semibold text-palm-700 shadow-lg">
          {t("catalog.savedToast")}
        </p>
      )}
    </div>
  );
}

/**
 * Evita que un doble clic envíe dos veces: `pending` solo deshabilita el botón
 * después del siguiente render; la referencia bloquea en el mismo instante.
 */
function useSingleSubmit() {
  const busy = useRef(false);
  return async (work: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    try {
      await work();
    } finally {
      busy.current = false;
    }
  };
}

export function ProductsView() {
  const t = useTranslations("Admin");
  const money = useMoney();
  const text = useLocalized();
  const can = useAdminCan();
  const isLive = useAdminRuntime().mode === "supabase";
  const { data, error } = useServiceQuery(() => catalogService.listProducts());
  const { data: categories } = useServiceQuery(() => catalogService.listCategories());
  // Precio de compra: solo con costs.read (RLS lo exige igual); sin permiso no se consulta ni se muestra la columna.
  const costVisible = can("costs.read");
  const { data: costs } = useServiceQuery(() => (costVisible ? catalogService.listProductCosts() : Promise.resolve(null)), costVisible ? "costs" : "");
  const action = useServiceAction();
  const exporter = useServiceAction();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [availability, setAvailability] = useState("all");
  const [status, setStatus] = useState("all");
  /** `"new"` = alta; un id = edición. */
  const [editing, setEditing] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const saved = useSavedToast();
  const closeSaved = () => { setEditing(null); action.clearError(); saved.show(); };
  const selected = editing && editing !== "new" ? (data?.find((row) => row.id === editing) ?? null) : null;
  // Exportación (solo lectura): todos los productos, activos e inactivos, con su id.
  const exportProducts = async () => {
    const result = await exporter.run(() => catalogService.exportCatalog());
    if (result.ok) downloadCsv(result.data.csv, catalogExportFileName(new Date()));
  };

  const q = query.trim().toLowerCase();
  const rows = (data ?? []).filter(
    (row) =>
      (category === "all" || row.parentCategory?.id === category) &&
      (availability === "all" || row.availability === availability) &&
      (status === "all" ||
        (status === "review" ? row.publicationStatus !== "published" : row.publicationStatus === "published" && (status === "active") === row.isActive)) &&
      (!q || [row.name.es, row.name.en, row.slug, row.sku ?? "", row.brand ?? ""].some((value) => value.toLowerCase().includes(q))),
  );

  const columns: Column<ProductRow>[] = [
    {
      key: "name",
      header: t("catalog.colProduct"),
      cell: (row) => (
        <div className="flex items-center gap-3">
          <CatalogImage path={row.images[0]?.storagePath ?? null} alt={row.images[0]?.alt.es ?? text(row.name)} className="size-11" />
          <div>
            <button type="button" onClick={() => setEditing(row.id)} className="text-left font-semibold text-ocean-950 hover:text-lagoon-600 hover:underline">
              {text(row.name)}
            </button>
            <p className="text-xs text-ocean-900/55">{text(row.unitLabel)}{row.brand ? ` · ${row.brand}` : ""}</p>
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
    {
      key: "price",
      header: t(costVisible ? "catalog.colSalePrice" : "catalog.colPrice"),
      align: "right",
      cell: (row) => (row.priceCents === null ? <Badge tone="warning">{t("catalog.noPrice")}</Badge> : <span className="font-semibold text-ocean-950">{money(row.priceCents)}</span>),
    },
    ...(costVisible
      ? [{
          key: "purchase",
          header: t("catalog.colPurchasePrice"),
          align: "right",
          cell: (row: ProductRow) => {
            if (!costs) return <span className="text-ocean-900/40">…</span>;
            const cents = costs[row.id];
            return cents === undefined ? <Badge tone="neutral">{t("catalog.noCost")}</Badge> : <span className="text-ocean-900/70">{money(cents)}</span>;
          },
        } satisfies Column<ProductRow>]
      : []),
    {
      key: "publication",
      header: t("catalog.colPublication"),
      cell: (row) => (
        <div className="flex flex-col items-start gap-1.5">
          <Badge tone={PUBLICATION_TONE[row.publicationStatus]}>{t(`catalog.publication.${row.publicationStatus}`)}</Badge>
          {row.publicationStatus === "draft" && can("catalog.write") && (
            <Button size="sm" variant="ghost" disabled={action.pending} onClick={() => action.run(() => catalogService.submitProductForReview(row.id))}>
              {t("catalog.submitReview")}
            </Button>
          )}
          {row.publicationStatus !== "published" && can("catalog.publish") && (
            <Button size="sm" variant="secondary" disabled={action.pending || row.priceCents === null}
              title={row.priceCents === null ? t("catalog.publishNeedsPrice") : undefined}
              onClick={() => action.run(() => catalogService.publishProduct(row.id))}>
              {t("catalog.publish")}
            </Button>
          )}
        </div>
      ),
    },
    { key: "availability", header: t("catalog.colAvailability"), hideBelow: "sm", cell: (row) => <Badge tone={AVAILABILITY_TONE[row.availability]}>{t(`catalog.availability.${row.availability}`)}</Badge> },
    {
      key: "active",
      header: t("catalog.colActive"),
      cell: (row) => (
        <Switch hideLabel label={t("catalog.activeLabel", { name: text(row.name) })} checked={row.isActive}
          disabled={!can("catalog.write") || row.publicationStatus !== "published"}
          onChange={(value) => action.run(() => catalogService.setProductActive(row.id, value))} />
      ),
    },
  ];

  return (
    <ModuleFrame
      module="products"
      notice={<Notice>{t(isLive ? "catalog.productsNoteLive" : "catalog.productsNote")}</Notice>}
      actions={
        (can("catalog.write") || (isLive && can("catalog.read"))) && (
          <div className="flex flex-wrap gap-2">
            {isLive && can("catalog.read") && (
              <Button variant="secondary" disabled={exporter.pending} onClick={exportProducts}>
                {exporter.pending ? t("catalogImport.exporting") : t("catalogImport.export")}
              </Button>
            )}
            {isLive && can("catalog.write") && <Button variant="secondary" onClick={() => setImporting(true)}>{t("catalogImport.open")}</Button>}
            {can("catalog.write") && <Button icon="plus" onClick={() => setEditing("new")}>{t("catalog.newProduct")}</Button>}
          </div>
        )
      }
    >
      <RuleError error={editing ? null : (action.error ?? exporter.error ?? error)} />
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
          <FilterSelect label={t("catalog.colActive")} value={status} onChange={(event) => setStatus(event.target.value)} className="sm:w-44">
            <option value="all">{`${t("catalog.colActive")}: ${t("common.all")}`}</option>
            <option value="active">{t("catalog.statusActive")}</option>
            <option value="inactive">{t("catalog.statusInactive")}</option>
            <option value="review">{t("catalog.statusUnpublished")}</option>
          </FilterSelect>
        </FilterBar>
        {error ? null : !data ? (
          <Loading />
        ) : (
          <>
            <DataTable caption={t("modules.products.title")} columns={columns} rows={rows} rowKey={(row) => row.id}
              empty={
                data.length === 0
                  ? <EmptyState icon="products" title={t("catalog.emptyProducts")} text={t("catalog.emptyProductsText")} />
                  : <EmptyState icon="search" title={t("common.noResults")} text={t("common.noResultsText")} />
              } />
            <p className="border-t border-ocean-900/[0.07] px-5 py-3 text-xs text-ocean-900/60">{t("ui.showing", { shown: rows.length, total: data.length })}</p>
          </>
        )}
      </Card>
      {isLive && importing && <CatalogImport open onClose={() => setImporting(false)} />}
      {editing === "new" && <ProductEditor key="new" product={null} onClose={() => setEditing(null)} onSaved={closeSaved} />}
      {selected && <ProductEditor key={selected.id} product={selected} onClose={() => { setEditing(null); action.clearError(); }} onSaved={closeSaved} />}
      <SavedToast shown={saved.shown} />
    </ModuleFrame>
  );
}

type ProductForm = {
  categoryId: string;
  taxProfileId: string;
  slug: string;
  sku: string;
  nameEs: string;
  nameEn: string;
  unitEs: string;
  unitEn: string;
  descriptionEs: string;
  descriptionEn: string;
  brand: string;
  price: string;
  compareAt: string;
  availability: ProductAvailability;
  maxPerOrder: string;
  sortOrder: string;
  isActive: boolean;
};

function productForm(product: ProductRow | null, canPublish: boolean): ProductForm {
  return {
    categoryId: product?.categoryId ?? "",
    taxProfileId: product?.taxProfileId ?? "",
    slug: product?.slug ?? "",
    sku: product?.sku ?? "",
    nameEs: product?.name.es ?? "",
    nameEn: product?.name.en ?? "",
    unitEs: product?.unitLabel.es ?? "",
    unitEn: product?.unitLabel.en ?? "",
    descriptionEs: product?.description?.es ?? "",
    descriptionEn: product?.description?.en ?? "",
    brand: product?.brand ?? "",
    price: moneyInput(product?.priceCents ?? null),
    compareAt: moneyInput(product?.compareAtPriceCents ?? null),
    availability: product?.availability ?? "available",
    maxPerOrder: product?.maxPerOrder ? String(product.maxPerOrder) : "",
    sortOrder: String(product?.sortOrder ?? 0),
    // Sin catalog.publish un producto nuevo nace como borrador (inactivo).
    isActive: product?.isActive ?? canPublish,
  };
}

/** Opciones de categoría agrupadas: principal y sus subcategorías. */
function CategoryOptions({ categories }: { categories: Category[] }) {
  const text = useLocalized();
  const parents = categories.filter((item) => !item.parentId).sort((a, b) => a.sortOrder - b.sortOrder);
  return (
    <>
      {parents.map((parent) => (
        <optgroup key={parent.id} label={text(parent.name)}>
          <option value={parent.id}>{text(parent.name)}</option>
          {categories
            .filter((child) => child.parentId === parent.id)
            .sort((a, b) => a.sortOrder - b.sortOrder)
            .map((child) => (
              <option key={child.id} value={child.id}>{`${text(parent.name)} › ${text(child.name)}`}</option>
            ))}
        </optgroup>
      ))}
    </>
  );
}

function ProductEditor({ product, onClose, onSaved }: { product: ProductRow | null; onClose: () => void; onSaved: () => void }) {
  const t = useTranslations("Admin");
  const locale = useLocale();
  const can = useAdminCan();
  const { data: options, error: optionsError } = useServiceQuery(() => catalogService.getCatalogOptions());
  const action = useServiceAction();
  const once = useSingleSubmit();
  const canPublish = can("catalog.publish");
  const [form, setForm] = useState<ProductForm>(() => productForm(product, canPublish));
  const [slugTouched, setSlugTouched] = useState(Boolean(product));
  const editable = can("catalog.write");
  // Precio, precio de comparación y perfil fiscal: solo con prices.write (también al crear).
  const pricesEditable = editable && can("prices.write");
  const published = product?.publicationStatus === "published";
  // Activar un producto sin publicar lo publica: solo quien tiene catalog.publish.
  const activeEditable = editable && (published || canPublish);
  // Precio de compra (privado, product_cost_estimates): se ve con costs.read y
  // se cambia con costs.write. Nunca forma parte del producto público.
  const money = useMoney();
  const costVisible = can("costs.read");
  const costEditable = editable && can("costs.write");
  const { data: cost, loading: costLoading } = useServiceQuery(
    () => (product && costVisible ? catalogService.getProductCost(product.id) : Promise.resolve(null)),
    product?.id ?? "new",
  );
  const [purchase, setPurchase] = useState<string | null>(null);
  const [supplier, setSupplier] = useState<string | null>(null);
  const [costError, setCostError] = useState<string | null>(null);
  // Alta guardada pero precio de compra fallido: el siguiente guardado actualiza, no duplica.
  const [savedId, setSavedId] = useState<string | null>(null);
  const purchaseValue = purchase ?? moneyInput(cost?.estimatedCostCents ?? null);
  const supplierValue = supplier ?? cost?.preferredSupplier ?? "";
  const set = <K extends keyof ProductForm>(key: K) => (value: ProductForm[K]) => setForm((current) => ({ ...current, [key]: value }));
  const field = (key: keyof ProductForm) => (event: { target: { value: string } }) => set(key)(event.target.value as never);

  const setNameEs = (value: string) => setForm((current) => ({ ...current, nameEs: value, slug: slugTouched ? current.slug : slugify(`${value} ${current.unitEs}`) }));
  const setUnitEs = (value: string) => setForm((current) => ({ ...current, unitEs: value, slug: slugTouched ? current.slug : slugify(`${current.nameEs} ${value}`) }));

  const submit = () => once(async () => {
    const input = {
      categoryId: form.categoryId,
      // Sin prices.write no se envía perfil: la base asigna el predeterminado (alta) o conserva el actual.
      taxProfileId: pricesEditable ? form.taxProfileId || ((!product && options?.taxProfiles.find((profile) => profile.isDefault && profile.isActive)?.id) || "") : null,
      slug: form.slug,
      sku: form.sku || null,
      name: { es: form.nameEs, en: form.nameEn },
      description: { es: form.descriptionEs, en: form.descriptionEn },
      brand: form.brand || null,
      unitLabel: { es: form.unitEs, en: form.unitEn },
      priceCents: pricesEditable ? parseMoney(form.price) : (product?.priceCents ?? null),
      compareAtPriceCents: pricesEditable ? parseMoney(form.compareAt) : (product?.compareAtPriceCents ?? null),
      availability: form.availability,
      maxPerOrder: parseInteger(form.maxPerOrder),
      sortOrder: parseInteger(form.sortOrder) ?? 0,
      isActive: activeEditable ? form.isActive : (product?.isActive ?? false),
    };
    if (!input.categoryId || input.taxProfileId === "") {
      action.run(async () => ({ ok: false, code: "invalidValue" as const }));
      return;
    }
    // Precio de compra: se valida antes de guardar nada. Vacío sin uno previo = no se captura.
    setCostError(null);
    const costTouched = costEditable && (purchase !== null || supplier !== null);
    const costCents = parseMoney(purchaseValue);
    const saveCost = costTouched && !(costCents === null && !cost && !supplierValue.trim());
    if (saveCost && (costCents === null || !Number.isInteger(costCents) || costCents < 0)) {
      if (costCents === null) setCostError(t("catalog.cost.required"));
      else action.run(async () => ({ ok: false, code: "invalidValue" as const }));
      return;
    }
    // Guardado correcto: se cierra el editor (el listado se recarga solo). Con
    // error sigue abierto y lo muestra. Las fotografías se agregan al editarlo.
    const existingId = product?.id ?? savedId;
    const result = await action.run<{ id: string } | void>(() =>
      existingId ? catalogService.updateProduct(existingId, input) : catalogService.createProduct(input),
    );
    if (!result.ok) return;
    const productId = existingId ?? (result.data as { id: string }).id;
    if (saveCost) {
      const costResult = await action.run(() =>
        catalogService.setProductCost(productId, { estimatedCostCents: costCents as number, preferredSupplier: supplierValue }),
      );
      if (!costResult.ok) {
        setSavedId(productId);
        setCostError(t("catalog.cost.savedProductOnly"));
        return;
      }
    }
    onSaved();
  });

  // Productos nuevos: perfil predeterminado (IVA 16 %) hasta que se elija otro. Los DEMO no se ofrecen.
  const defaultTaxProfileId = (!product && options?.taxProfiles.find((profile) => profile.isDefault && profile.isActive)?.id) || "";
  const taxProfileId = form.taxProfileId || defaultTaxProfileId;
  const taxProfiles = (options?.taxProfiles ?? []).filter(
    (profile) => (profile.isActive && !isDemoTaxProfileCode(profile.code)) || profile.id === taxProfileId,
  );

  return (
    <Drawer open onClose={onClose} title={product ? t("catalog.editProduct") : t("catalog.newProduct")} closeLabel={t("common.close")}
      footer={editable && (
        <div className="flex gap-2">
          <Button onClick={submit} disabled={action.pending || !options}>{t("common.save")}</Button>
          <Button variant="secondary" onClick={onClose}>{t("common.cancel")}</Button>
        </div>
      )}>
      <div className="space-y-6">
        <RuleError error={optionsError} />
        {product && <p className="text-xs text-ocean-900/55">{t("catalog.updatedAt")}: {formatDateTime(product.updatedAt, locale)}</p>}

        <section className="space-y-4">
          <h3 className="text-sm font-semibold">{t("catalog.sectionGeneral")}</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label={t("catalog.nameEs")} required value={form.nameEs} disabled={!editable} onChange={(event) => setNameEs(event.target.value)} />
            <TextField label={t("catalog.nameEn")} required value={form.nameEn} disabled={!editable} onChange={field("nameEn")} />
            <TextField label={t("catalog.unitEs")} required hint={t("catalog.unitHint")} value={form.unitEs} disabled={!editable} onChange={(event) => setUnitEs(event.target.value)} />
            <TextField label={t("catalog.unitEn")} required value={form.unitEn} disabled={!editable} onChange={field("unitEn")} />
            <SelectField label={t("catalog.colCategory")} required value={form.categoryId} disabled={!editable || !options} onChange={field("categoryId")}>
              <option value="">{t("catalog.choose")}</option>
              {options && <CategoryOptions categories={options.categories} />}
            </SelectField>
            <TextField label={t("catalog.brand")} requirementLabel={t("common.optional")} value={form.brand} disabled={!editable} onChange={field("brand")} />
            <TextField label={t("catalog.slug")} required hint={t("catalog.slugHint")} value={form.slug} disabled={!editable}
              onChange={(event) => { setSlugTouched(true); set("slug")(event.target.value); }} />
            <TextField label={t("catalog.sku")} requirementLabel={t("common.optional")} value={form.sku} disabled={!editable} onChange={field("sku")} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextareaField label={t("catalog.descriptionEs")} requirementLabel={t("common.optional")} rows={3} value={form.descriptionEs} disabled={!editable} onChange={field("descriptionEs")} />
            <TextareaField label={t("catalog.descriptionEn")} requirementLabel={t("common.optional")} rows={3} value={form.descriptionEn} disabled={!editable} onChange={field("descriptionEn")} />
          </div>
        </section>

        <section className="space-y-4 rounded-xl border border-ocean-900/10 p-4">
          <div>
            <h3 className="text-sm font-semibold">{t("catalog.priceTitle")}</h3>
            <p className="text-xs text-ocean-900/60">{t(pricesEditable ? "catalog.priceHintForm" : "catalog.pricesByOwner")}</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label={t("catalog.priceMxn")} required={published} inputMode="decimal" placeholder="0.00" value={form.price} disabled={!pricesEditable} onChange={field("price")} />
            <TextField label={t("catalog.compareAt")} requirementLabel={t("common.optional")} hint={t("catalog.compareAtHint")} inputMode="decimal" placeholder="0.00" value={form.compareAt} disabled={!pricesEditable} onChange={field("compareAt")} />
            <SelectField label={t("catalog.taxProfile")} required hint={t("catalog.taxProfileHint")} value={taxProfileId} disabled={!pricesEditable || !options} onChange={field("taxProfileId")}>
              <option value="">{t("catalog.choose")}</option>
              {taxProfiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.code} · {profile.nameEs}</option>)}
            </SelectField>
          </div>
          {costVisible && (
            <PurchasePriceFields
              loading={costLoading && Boolean(product)}
              editable={costEditable}
              purchase={purchaseValue}
              supplier={supplierValue}
              hasCost={Boolean(cost)}
              saleCents={pricesEditable ? parseMoney(form.price) : (product?.priceCents ?? null)}
              money={money}
              error={costError}
              onPurchase={setPurchase}
              onSupplier={setSupplier}
            />
          )}
        </section>

        <section className="space-y-4 rounded-xl border border-ocean-900/10 p-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <SelectField label={t("catalog.colAvailability")} value={form.availability} disabled={!editable} hint={t("catalog.availabilityHint")}
              onChange={(event) => set("availability")(event.target.value as ProductAvailability)}>
              {AVAILABILITY.map((value) => <option key={value} value={value}>{t(`catalog.availability.${value}`)}</option>)}
            </SelectField>
            <TextField label={t("catalog.maxPerOrder")} requirementLabel={t("common.optional")} inputMode="numeric" value={form.maxPerOrder} disabled={!editable} onChange={field("maxPerOrder")} />
            <TextField label={t("catalog.sortOrder")} inputMode="numeric" value={form.sortOrder} disabled={!editable} onChange={field("sortOrder")} />
          </div>
          {product && (
            <div className="flex items-center gap-2 text-sm">
              <span className="text-ocean-900/60">{t("catalog.colPublication")}:</span>
              <Badge tone={PUBLICATION_TONE[product.publicationStatus]}>{t(`catalog.publication.${product.publicationStatus}`)}</Badge>
            </div>
          )}
          {activeEditable ? (
            <Switch label={t("catalog.colActive")} hint={t(published ? "catalog.activeHint" : "catalog.activatePublishes")} checked={form.isActive} onChange={set("isActive")} />
          ) : (
            <Notice>{t("catalog.draftNotice")}</Notice>
          )}
        </section>

        <RuleError error={action.error} />

        {product ? (
          <>
            <ProductImages product={product} editable={editable} />
            <ProductHighlights product={product} editable={editable} />
          </>
        ) : (
          <Notice>{t("catalog.images.afterCreate")}</Notice>
        )}
      </div>
    </Drawer>
  );
}

/** Secciones comerciales de la tienda (Más vendidos, Recomendados…). */
function ProductHighlights({ product, editable }: { product: ProductRow; editable: boolean }) {
  const t = useTranslations("Admin");
  const action = useServiceAction();
  const [selected, setSelected] = useState<ProductHighlight[]>(product.highlights);
  const [saved, setSaved] = useState(false);
  const changed = PRODUCT_HIGHLIGHTS.some((highlight) => selected.includes(highlight) !== product.highlights.includes(highlight));

  const toggle = (highlight: ProductHighlight) => {
    setSaved(false);
    setSelected((current) => (current.includes(highlight) ? current.filter((item) => item !== highlight) : [...current, highlight]));
  };

  return (
    <section className="space-y-3 rounded-xl border border-ocean-900/10 p-4">
      <div>
        <h3 className="text-sm font-semibold">{t("catalog.highlights.title")}</h3>
        <p className="text-xs text-ocean-900/60">{t("catalog.highlights.hint")}</p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {PRODUCT_HIGHLIGHTS.map((highlight) => (
          <label key={highlight} className="flex items-center gap-2 rounded-lg border border-ocean-900/10 px-3 py-2 text-sm">
            <input type="checkbox" className="size-4 accent-lagoon-600" checked={selected.includes(highlight)} disabled={!editable} onChange={() => toggle(highlight)} />
            {t(`catalog.highlights.${highlight}`)}
          </label>
        ))}
      </div>
      {editable && (
        <div className="flex items-center gap-3">
          <Button size="sm" variant="secondary" disabled={!changed || action.pending}
            onClick={async () => {
              const result = await action.run(() => catalogService.setProductHighlights(product.id, selected));
              if (result.ok) setSaved(true);
            }}>
            {t("catalog.highlights.save")}
          </Button>
          {saved && !changed && <span className="text-xs text-palm-700">{t("catalog.highlights.saved")}</span>}
        </div>
      )}
      <RuleError error={action.error} />
    </section>
  );
}

/**
 * Precio de compra (privado): lo que Vacation Pantry paga al proveedor. Vive en
 * product_cost_estimates (RLS costs.read / costs.write), nunca en el producto
 * público. Margen de referencia = precio de venta − precio de compra.
 */
function PurchasePriceFields({ loading, editable, purchase, supplier, hasCost, saleCents, money, error, onPurchase, onSupplier }: {
  loading: boolean;
  editable: boolean;
  purchase: string;
  supplier: string;
  hasCost: boolean;
  saleCents: number | null;
  money: (cents: number) => string;
  error: string | null;
  onPurchase: (value: string) => void;
  onSupplier: (value: string) => void;
}) {
  const t = useTranslations("Admin");
  if (loading) return <Loading />;
  const cents = parseMoney(purchase);
  const margin = saleCents !== null && !Number.isNaN(saleCents) && cents !== null && !Number.isNaN(cents) ? saleCents - cents : null;
  return (
    <div className="space-y-3 border-t border-ocean-900/10 pt-4">
      <div>
        <h4 className="text-sm font-semibold">{t("catalog.cost.title")}</h4>
        <p className="text-xs text-ocean-900/60">{t("catalog.cost.hint")}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={t("catalog.cost.estimated")} requirementLabel={hasCost ? undefined : t("common.optional")} inputMode="decimal" placeholder="0.00"
          value={purchase} disabled={!editable} onChange={(event) => onPurchase(event.target.value)} />
        <TextField label={t("catalog.cost.supplier")} requirementLabel={t("common.optional")} value={supplier} disabled={!editable}
          onChange={(event) => onSupplier(event.target.value)} />
      </div>
      {!hasCost && !purchase && <p className="text-xs text-ocean-900/55">{t("catalog.cost.none")}</p>}
      {!editable && <p className="text-xs text-ocean-900/55">{t("catalog.cost.readOnly")}</p>}
      {margin !== null && (
        <p className="text-sm">
          {t("catalog.cost.margin")}: <span className={`font-semibold tabular-nums ${margin < 0 ? "text-coral-600" : ""}`}>{money(margin)}</span>
          {saleCents !== null && saleCents > 0 && <span className="text-ocean-900/60"> ({((margin / saleCents) * 100).toFixed(1)} %)</span>}
        </p>
      )}
      {error && <Notice tone="warning">{error}</Notice>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Categorías
// ---------------------------------------------------------------------------

export function CategoriesView() {
  const t = useTranslations("Admin");
  const text = useLocalized();
  const can = useAdminCan();
  const { data, error } = useServiceQuery(() => catalogService.listCategories());
  const action = useServiceAction();
  const [editing, setEditing] = useState<string | null>(null);
  const saved = useSavedToast();
  const closeSaved = () => { setEditing(null); action.clearError(); saved.show(); };
  const flat = (data ?? []).flatMap((category) => [category, ...category.children]);
  const selected = editing && editing !== "new" ? (flat.find((item) => item.id === editing) ?? null) : null;

  const row = (category: Category & { productCount: number }, child = false) => (
    <li key={category.id} className={`flex items-center gap-3 py-3 pr-5 ${child ? "pl-12" : "pl-5"}`}>
      <CatalogImage path={category.imagePath} alt={text(category.name)} className={child ? "size-8" : "size-10"} />
      <div className="min-w-0 flex-1">
        <button type="button" onClick={() => setEditing(category.id)} className={`text-left text-sm ${child ? "" : "font-semibold"} text-ocean-950 hover:text-lagoon-600 hover:underline`}>
          {text(category.name)}
        </button>
        <p className="text-xs text-ocean-900/55">/{category.slug} · {t("catalog.productCount", { count: category.productCount })}</p>
      </div>
      {child && <Badge tone="neutral">{t("catalog.subcategory")}</Badge>}
      {!category.isActive && <Badge tone="warning">{t("catalog.statusInactive")}</Badge>}
      <Switch hideLabel label={t("catalog.activeLabel", { name: text(category.name) })} checked={category.isActive} disabled={!can("catalog.write")}
        onChange={(value) => action.run(() => catalogService.setCategoryActive(category.id, value))} />
    </li>
  );

  return (
    <ModuleFrame
      module="categories"
      notice={<Notice>{t("catalog.categoriesNote")}</Notice>}
      actions={can("catalog.write") && <Button icon="plus" onClick={() => setEditing("new")}>{t("catalog.newCategory")}</Button>}
    >
      <RuleError error={editing ? null : (action.error ?? error)} />
      <Card padded={false}>
        {error ? null : !data ? <Loading /> : data.length === 0 ? (
          <EmptyState icon="categories" title={t("catalog.emptyCategories")} text={t("catalog.emptyCategoriesText")} />
        ) : (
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
      {editing === "new" && data && <CategoryEditor key="new" category={null} tree={data} onClose={() => setEditing(null)} onSaved={closeSaved} />}
      {selected && data && <CategoryEditor key={selected.id} category={selected} tree={data} onClose={() => { setEditing(null); action.clearError(); }} onSaved={closeSaved} />}
      <SavedToast shown={saved.shown} />
    </ModuleFrame>
  );
}

function CategoryEditor({
  category,
  tree,
  onClose,
  onSaved,
}: {
  category: Category | null;
  tree: CategoryRow[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations("Admin");
  const text = useLocalized();
  const can = useAdminCan();
  const action = useServiceAction();
  const imageAction = useServiceAction();
  const once = useSingleSubmit();
  const editable = can("catalog.write");
  const hasChildren = Boolean(category && tree.some((item) => item.id === category.id && item.children.length > 0));
  const [slugTouched, setSlugTouched] = useState(Boolean(category));
  const [form, setForm] = useState({
    parentId: category?.parentId ?? "",
    slug: category?.slug ?? "",
    nameEs: category?.name.es ?? "",
    nameEn: category?.name.en ?? "",
    descriptionEs: category?.description?.es ?? "",
    descriptionEn: category?.description?.en ?? "",
    sortOrder: String(category?.sortOrder ?? 0),
    isActive: category?.isActive ?? true,
  });
  const field = (key: keyof typeof form) => (event: { target: { value: string } }) => setForm((current) => ({ ...current, [key]: event.target.value }));

  const submit = () => once(async () => {
    const input = {
      parentId: form.parentId || null,
      slug: form.slug,
      name: { es: form.nameEs, en: form.nameEn },
      description: { es: form.descriptionEs, en: form.descriptionEn },
      sortOrder: parseInteger(form.sortOrder) ?? 0,
      isActive: form.isActive,
    };
    const result = await action.run<unknown>(() =>
      category ? catalogService.updateCategory(category.id, input) : catalogService.createCategory(input),
    );
    if (result.ok) onSaved();
  });

  // Solo categorías principales pueden ser padre, y nunca la propia.
  const parents = tree.filter((item) => item.id !== category?.id);

  return (
    <Drawer open onClose={onClose} title={category ? t("catalog.editCategory") : t("catalog.newCategory")} closeLabel={t("common.close")}
      footer={editable && (
        <div className="flex gap-2">
          <Button onClick={submit} disabled={action.pending}>{t("common.save")}</Button>
          <Button variant="secondary" onClick={onClose}>{t("common.cancel")}</Button>
        </div>
      )}>
      <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label={t("catalog.nameEs")} required value={form.nameEs} disabled={!editable} maxLength={80}
            onChange={(event) => { const value = event.target.value; setForm((current) => ({ ...current, nameEs: value, slug: slugTouched ? current.slug : slugify(value) })); }} />
          <TextField label={t("catalog.nameEn")} required value={form.nameEn} disabled={!editable} maxLength={80} onChange={field("nameEn")} />
          <SelectField label={t("catalog.parent")} hint={hasChildren ? t("catalog.parentLocked") : t("catalog.parentHint")} value={form.parentId}
            disabled={!editable || hasChildren} onChange={field("parentId")}>
            <option value="">{t("catalog.noParent")}</option>
            {parents.map((item) => <option key={item.id} value={item.id}>{text(item.name)}</option>)}
          </SelectField>
          <TextField label={t("catalog.slug")} required hint={t("catalog.slugHint")} value={form.slug} disabled={!editable}
            onChange={(event) => { setSlugTouched(true); field("slug")(event); }} />
          <TextField label={t("catalog.sortOrder")} inputMode="numeric" value={form.sortOrder} disabled={!editable} onChange={field("sortOrder")} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextareaField label={t("catalog.descriptionEs")} requirementLabel={t("common.optional")} rows={3} value={form.descriptionEs} disabled={!editable} onChange={field("descriptionEs")} />
          <TextareaField label={t("catalog.descriptionEn")} requirementLabel={t("common.optional")} rows={3} value={form.descriptionEn} disabled={!editable} onChange={field("descriptionEn")} />
        </div>
        <Switch label={t("catalog.colActive")} hint={t("catalog.categoryActiveHint")} checked={form.isActive} disabled={!editable}
          onChange={(value) => setForm((current) => ({ ...current, isActive: value }))} />
        <RuleError error={action.error} />

        {category ? (
          <section className="space-y-4 rounded-xl border border-ocean-900/10 p-4">
            <h3 className="text-sm font-semibold">{t("catalog.images.categoryTitle")}</h3>
            <div className="flex items-center gap-4">
              <CatalogImage path={category.imagePath} alt={text(category.name)} className="size-20" />
              {category.imagePath && editable && (
                <Button size="sm" variant="danger" disabled={imageAction.pending} onClick={() => imageAction.run(() => catalogService.setCategoryImage(category.id, null))}>
                  {t("catalog.images.remove")}
                </Button>
              )}
            </div>
            {editable && (
              <ImageUploader
                folder="categories"
                ownerId={category.id}
                label={category.imagePath ? t("catalog.images.replace") : t("catalog.images.add")}
                onUploaded={async (uploaded) => (await imageAction.run(() => catalogService.setCategoryImage(category.id, uploaded.storagePath))).ok}
              />
            )}
            <RuleError error={imageAction.error} />
          </section>
        ) : (
          <Notice>{t("catalog.images.afterCreateCategory")}</Notice>
        )}
      </div>
    </Drawer>
  );
}
