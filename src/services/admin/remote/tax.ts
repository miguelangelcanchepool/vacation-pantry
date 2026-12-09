"use server";

/**
 * Server Actions del módulo fiscal (modo Supabase, migración 2000).
 *
 *  - Perfiles: datos generales, activación, validación del contador y perfil
 *    predeterminado para productos nuevos.
 *  - Tasas: versiones con vigencia (tax_profile_rates). Las vigentes o
 *    pasadas no cambian; solo se programan o cancelan versiones futuras.
 *  - Clasificación del catálogo: perfil, revisión y datos CFDI por producto.
 *
 * Cada acción pasa por `remoteContext()` (sesión, cuenta activa, permiso y
 * MFA); después RLS y los disparadores de la base vuelven a decidir.
 */
import { revalidateTag } from "next/cache";
import { checkTaxRate, type IepsQuotaMeasure, type TaxTreatment } from "@/lib/business-rules";
import type {
  ProductTaxRow,
  ProductTaxUpdate,
  TaxProfileInput,
  TaxProfileRow,
  TaxProfileUpdate,
  TaxRateInput,
  TaxRateRow,
} from "../settings";
import type { ServiceResult } from "../types";
import { dbFailure, ok, remoteContext, type RemoteClient } from "./guard";
import { readTaxProfiles, storeToday } from "./tax-read";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAT_PRODUCT = /^[0-9]{8}$/;
const SAT_UNIT = /^[A-Z0-9]{1,3}$/;
const TAX_OBJECTS = ["01", "02", "03", "04"];
const blank = (value: string | null | undefined) => (value && value.trim() ? value.trim() : null);

async function adminNames(supabase: RemoteClient, ids: Array<string | null>): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (unique.length === 0) return new Map();
  const { data } = await supabase.from("admin_users").select("id, full_name").in("id", unique);
  return new Map((data ?? []).map((row) => [String(row.id), String(row.full_name)]));
}

/** Errores de la base que el usuario puede corregir. */
function rateFailure(error: { code?: string; message?: string }, operation: string): ServiceResult {
  const message = error.message ?? "";
  if (error.code === "23505") return { ok: false, code: "taxRateExists" };
  if (message.includes("tax_rate_locked")) return { ok: false, code: "taxRateLocked" };
  if (message.includes("tax_rate_backdated")) return { ok: false, code: "taxRateBackdated" };
  return dbFailure(error, operation);
}

function profileFields(input: TaxProfileUpdate) {
  const satProductCode = blank(input.satProductCode);
  const satTaxObject = blank(input.satTaxObject);
  if (!input.nameEs.trim() || input.nameEs.trim().length > 120) return null;
  if (satProductCode && !SAT_PRODUCT.test(satProductCode)) return null;
  if (satTaxObject && !TAX_OBJECTS.includes(satTaxObject)) return null;
  return {
    name_es: input.nameEs.trim(),
    sat_product_code: satProductCode,
    sat_tax_object: satTaxObject,
    notes: blank(input.notes),
  };
}

function rateFields(input: TaxRateInput) {
  const rule = checkTaxRate(input);
  if (!rule.ok) return null;
  return {
    valid_from: input.validFrom,
    iva_treatment: input.ivaTreatment,
    iva_rate: input.ivaRate,
    ieps_rate: input.iepsRate,
    ieps_quota_cents: input.iepsQuotaCents ?? 0,
    ieps_quota_measure: input.iepsQuotaCents ? input.iepsQuotaMeasure : null,
    legal_basis: blank(input.legalBasis),
  };
}

// ---------------------------------------------------------------------------
// Perfiles
// ---------------------------------------------------------------------------

export async function listTaxProfilesRemote(): Promise<ServiceResult<TaxProfileRow[]>> {
  const context = await remoteContext("catalog.read");
  if (!context.ok) return context.failure;
  const { supabase } = context;
  const [profiles, products] = await Promise.all([
    readTaxProfiles(supabase),
    supabase.from("products").select("tax_profile_id").is("deleted_at", null),
  ]);
  if (profiles.error) return dbFailure(profiles.error, "Leer perfiles fiscales");
  if (products.error) return dbFailure(products.error, "Contar productos por perfil");
  const counts = new Map<string, number>();
  for (const row of products.data ?? []) counts.set(String(row.tax_profile_id), (counts.get(String(row.tax_profile_id)) ?? 0) + 1);
  return ok(profiles.data.map((profile) => ({ ...profile, productCount: counts.get(profile.id) ?? 0 })));
}

/** Alta: el perfil y su primera tasa (vigente desde la fecha indicada). */
export async function createTaxProfileRemote(input: TaxProfileInput): Promise<ServiceResult> {
  const context = await remoteContext("tax.write");
  if (!context.ok) return context.failure;
  const code = input.code.trim().toUpperCase();
  const fields = profileFields(input);
  const rate = rateFields(input.rate);
  if (!/^[A-Z0-9_]{2,30}$/.test(code) || !fields || !rate) return { ok: false, code: "invalidValue" };
  if (/^DEMO[_-]/.test(code)) return { ok: false, code: "taxProfileDemo" };
  if (rate.valid_from < storeToday()) return { ok: false, code: "taxRateBackdated" };

  const { supabase } = context;
  // Las columnas de tasa del perfil son históricas, pero la tabla las exige.
  const { data, error } = await supabase
    .from("tax_profiles")
    .insert({ code, ...fields, iva_treatment: rate.iva_treatment, iva_rate: rate.iva_rate, ieps_rate: rate.ieps_rate })
    .select("id")
    .single();
  if (error) return error.code === "23505" ? { ok: false, code: "duplicateCode" } : dbFailure(error, "Crear perfil fiscal");
  const inserted = await supabase.from("tax_profile_rates").insert({ tax_profile_id: data.id, ...rate });
  if (inserted.error) return rateFailure(inserted.error, "Crear tasa inicial");
  return catalogChanged();
}

/** Datos generales (el código y las tasas no se editan aquí). */
export async function updateTaxProfileRemote(profileId: string, input: TaxProfileUpdate): Promise<ServiceResult> {
  const context = await remoteContext("tax.write");
  if (!context.ok) return context.failure;
  const fields = profileFields(input);
  if (!UUID.test(profileId) || !fields) return { ok: false, code: "invalidValue" };
  const { error, count } = await context.supabase.from("tax_profiles").update(fields, { count: "exact" }).eq("id", profileId);
  if (error) return dbFailure(error, "Editar perfil fiscal");
  return count === 0 ? { ok: false, code: "notFound" } : catalogChanged();
}

export async function setTaxProfileActiveRemote(profileId: string, isActive: boolean): Promise<ServiceResult> {
  const context = await remoteContext("tax.write");
  if (!context.ok) return context.failure;
  const { error, count } = await context.supabase
    .from("tax_profiles")
    .update({ is_active: isActive }, { count: "exact" })
    .eq("id", profileId);
  if (error) return dbFailure(error, "Actualizar perfil fiscal");
  return count === 0 ? { ok: false, code: "notFound" } : catalogChanged();
}

/** Registro de la validación del contador (no cambia tasas ni productos). */
export async function setTaxProfileValidatedRemote(profileId: string, validated: boolean, notes: string | null): Promise<ServiceResult> {
  const context = await remoteContext("tax.write");
  if (!context.ok) return context.failure;
  const { error, count } = await context.supabase
    .from("tax_profiles")
    .update(
      validated
        ? { validated_at: new Date().toISOString(), validated_by: context.account.id, validation_notes: blank(notes) }
        : { validated_at: null, validated_by: null, validation_notes: blank(notes) },
      { count: "exact" },
    )
    .eq("id", profileId);
  if (error) return dbFailure(error, "Validar perfil fiscal");
  return count === 0 ? { ok: false, code: "notFound" } : catalogChanged();
}

/** Perfil que se propone al crear un producto (uno solo). */
export async function setDefaultTaxProfileRemote(profileId: string): Promise<ServiceResult> {
  const context = await remoteContext("tax.write");
  if (!context.ok) return context.failure;
  const { supabase } = context;
  const target = await supabase.from("tax_profiles").select("code, is_active").eq("id", profileId).maybeSingle();
  if (target.error) return dbFailure(target.error, "Leer perfil fiscal");
  if (!target.data) return { ok: false, code: "notFound" };
  if (!target.data.is_active || /^DEMO[_-]/i.test(String(target.data.code))) return { ok: false, code: "taxProfileNotReady" };
  const cleared = await supabase.from("tax_profiles").update({ is_default_for_new_products: false }).eq("is_default_for_new_products", true);
  if (cleared.error) return dbFailure(cleared.error, "Quitar predeterminado");
  const set = await supabase.from("tax_profiles").update({ is_default_for_new_products: true }).eq("id", profileId);
  return set.error ? dbFailure(set.error, "Asignar predeterminado") : catalogChanged();
}

// ---------------------------------------------------------------------------
// Tasas con vigencia
// ---------------------------------------------------------------------------

type RateDbRow = {
  id: string;
  valid_from: string;
  iva_treatment: TaxTreatment;
  iva_rate: number | string;
  ieps_rate: number | string;
  ieps_quota_cents: number | string;
  ieps_quota_measure: IepsQuotaMeasure | null;
  legal_basis: string | null;
  created_by: string | null;
  created_at: string;
};

export async function listTaxRatesRemote(profileId: string): Promise<ServiceResult<TaxRateRow[]>> {
  const context = await remoteContext("catalog.read");
  if (!context.ok) return context.failure;
  if (!UUID.test(profileId)) return { ok: false, code: "invalidValue" };
  const { supabase } = context;
  const { data, error } = await supabase
    .from("tax_profile_rates")
    .select("id, valid_from, iva_treatment, iva_rate, ieps_rate, ieps_quota_cents, ieps_quota_measure, legal_basis, created_by, created_at")
    .eq("tax_profile_id", profileId)
    .order("valid_from", { ascending: false })
    .returns<RateDbRow[]>();
  if (error) return dbFailure(error, "Leer tasas");
  const names = await adminNames(supabase, data.map((row) => row.created_by));
  const today = storeToday();
  const current = data.find((row) => row.valid_from <= today)?.id ?? null;
  return ok(
    data.map((row) => ({
      id: row.id,
      validFrom: row.valid_from,
      ivaTreatment: row.iva_treatment,
      ivaRate: Number(row.iva_rate),
      iepsRate: Number(row.ieps_rate),
      iepsQuotaCents: Number(row.ieps_quota_cents) > 0 ? Number(row.ieps_quota_cents) : null,
      iepsQuotaMeasure: row.ieps_quota_measure,
      legalBasis: row.legal_basis,
      createdByName: row.created_by ? (names.get(row.created_by) ?? null) : null,
      state: row.valid_from > today ? "scheduled" : row.id === current ? "current" : "previous",
    })),
  );
}

/** Programa una tasa nueva (desde hoy o una fecha futura). */
export async function addTaxRateRemote(profileId: string, input: TaxRateInput): Promise<ServiceResult> {
  const context = await remoteContext("tax.write");
  if (!context.ok) return context.failure;
  const rate = rateFields(input);
  if (!UUID.test(profileId) || !rate) return { ok: false, code: "invalidValue" };
  if (rate.valid_from < storeToday()) return { ok: false, code: "taxRateBackdated" };
  const { error } = await context.supabase.from("tax_profile_rates").insert({ tax_profile_id: profileId, ...rate });
  return error ? rateFailure(error, "Programar tasa") : catalogChanged();
}

/** Cancela una tasa programada (las vigentes y pasadas no se borran). */
export async function deleteTaxRateRemote(rateId: string): Promise<ServiceResult> {
  const context = await remoteContext("tax.write");
  if (!context.ok) return context.failure;
  if (!UUID.test(rateId)) return { ok: false, code: "invalidValue" };
  const { error, count } = await context.supabase.from("tax_profile_rates").delete({ count: "exact" }).eq("id", rateId);
  if (error) return rateFailure(error, "Cancelar tasa");
  return count === 0 ? { ok: false, code: "notFound" } : catalogChanged();
}

// ---------------------------------------------------------------------------
// Clasificación fiscal del catálogo
// ---------------------------------------------------------------------------

type ProductDbRow = {
  id: string;
  sku: string | null;
  name_es: string;
  is_active: boolean;
  tax_profile_id: string;
  tax_review_status: "pending" | "validated";
  tax_review_notes: string | null;
  tax_reviewed_at: string | null;
  tax_reviewed_by: string | null;
  sat_product_code: string | null;
  sat_unit_code: string | null;
  ieps_measure_per_unit: number | string | null;
};

export async function listProductTaxRemote(): Promise<ServiceResult<ProductTaxRow[]>> {
  const context = await remoteContext("catalog.read");
  if (!context.ok) return context.failure;
  const { supabase } = context;
  const [products, profiles] = await Promise.all([
    supabase
      .from("products")
      .select("id, sku, name_es, is_active, tax_profile_id, tax_review_status, tax_review_notes, tax_reviewed_at, tax_reviewed_by, sat_product_code, sat_unit_code, ieps_measure_per_unit")
      .is("deleted_at", null)
      .order("name_es")
      .returns<ProductDbRow[]>(),
    readTaxProfiles(supabase),
  ]);
  if (products.error) return dbFailure(products.error, "Leer clasificación fiscal");
  if (profiles.error) return dbFailure(profiles.error, "Leer perfiles fiscales");
  const byId = new Map(profiles.data.map((profile) => [profile.id, profile]));
  const names = await adminNames(supabase, products.data.map((row) => row.tax_reviewed_by));
  return ok(
    products.data.map((row) => {
      const profile = byId.get(row.tax_profile_id);
      const measure = row.ieps_measure_per_unit === null ? null : Number(row.ieps_measure_per_unit);
      // Mismas condiciones que private.product_tax_ready.
      const sellable = Boolean(
        profile && profile.isActive && !/^DEMO[_-]/i.test(profile.code) && profile.validFrom
          && (profile.iepsQuotaMeasure !== "liter" || measure !== null),
      );
      return {
        id: row.id,
        sku: row.sku,
        nameEs: row.name_es,
        isActive: row.is_active,
        taxProfileId: row.tax_profile_id,
        taxProfileCode: profile?.code ?? "—",
        reviewStatus: row.tax_review_status,
        reviewNotes: row.tax_review_notes,
        reviewedAt: row.tax_reviewed_at,
        reviewedByName: row.tax_reviewed_by ? (names.get(row.tax_reviewed_by) ?? null) : null,
        satProductCode: row.sat_product_code,
        satUnitCode: row.sat_unit_code,
        iepsMeasurePerUnit: measure,
        sellable,
      };
    }),
  );
}

/** Asigna perfil y registra la revisión fiscal de un producto. */
export async function updateProductTaxRemote(productId: string, input: ProductTaxUpdate): Promise<ServiceResult> {
  const context = await remoteContext("tax.write");
  if (!context.ok) return context.failure;
  const satProductCode = blank(input.satProductCode);
  const satUnitCode = blank(input.satUnitCode)?.toUpperCase() ?? null;
  if (
    !UUID.test(productId) || !UUID.test(input.taxProfileId)
    || !["pending", "validated"].includes(input.reviewStatus)
    || (satProductCode && !SAT_PRODUCT.test(satProductCode))
    || (satUnitCode && !SAT_UNIT.test(satUnitCode))
    || (input.iepsMeasurePerUnit !== null && !(input.iepsMeasurePerUnit > 0 && input.iepsMeasurePerUnit < 1000))
  ) return { ok: false, code: "invalidValue" };

  const { supabase, account } = context;
  const current = await supabase.from("products").select("tax_profile_id").eq("id", productId).maybeSingle();
  if (current.error) return dbFailure(current.error, "Leer producto");
  if (!current.data) return { ok: false, code: "notFound" };
  // Cambiar el perfil también exige prices.write (disparador de la base).
  if (current.data.tax_profile_id !== input.taxProfileId && !account.permissions.includes("prices.write")) {
    return { ok: false, code: "forbidden" };
  }
  const { error, count } = await supabase
    .from("products")
    .update(
      {
        tax_profile_id: input.taxProfileId,
        tax_review_status: input.reviewStatus,
        tax_review_notes: blank(input.reviewNotes),
        sat_product_code: satProductCode,
        sat_unit_code: satUnitCode,
        ieps_measure_per_unit: input.iepsMeasurePerUnit,
      },
      { count: "exact" },
    )
    .eq("id", productId);
  if (error) return error.code === "42501" ? { ok: false, code: "forbidden" } : dbFailure(error, "Clasificar producto");
  return count === 0 ? { ok: false, code: "notFound" } : catalogChanged();
}

/**
 * La vista pública del catálogo solo muestra productos con perfil fiscal listo
 * para vender (migración 2000): cualquier cambio fiscal vence su caché.
 */
function catalogChanged(): ServiceResult {
  revalidateTag("catalog", "max");
  return ok(undefined);
}
