import "server-only";

/**
 * Lectura de perfiles fiscales con su tasa vigente (migración 2000).
 * Las tasas viven en tax_profile_rates (versiones con vigencia); la vista
 * tax_profile_current_rates devuelve la versión que rige hoy y el próximo
 * cambio programado. Las columnas de tasa de tax_profiles son históricas.
 */
import type { IepsQuotaMeasure, TaxTreatment } from "@/lib/business-rules";
import type { TaxProfile } from "../types";
import type { RemoteClient } from "./guard";

const PROFILE_COLUMNS =
  "id, code, name_es, sat_product_code, sat_tax_object, is_default_for_new_products, validated_at, validation_notes, notes, is_active";
const CURRENT_COLUMNS =
  "tax_profile_id, valid_from, iva_treatment, iva_rate, ieps_rate, ieps_quota_cents, ieps_quota_measure, next_change_on";

type ProfileRow = {
  id: string;
  code: string;
  name_es: string;
  sat_product_code: string | null;
  sat_tax_object: string | null;
  is_default_for_new_products: boolean;
  validated_at: string | null;
  validation_notes: string | null;
  notes: string | null;
  is_active: boolean;
};

type CurrentRow = {
  tax_profile_id: string;
  valid_from: string | null;
  iva_treatment: TaxTreatment | null;
  iva_rate: number | string | null;
  ieps_rate: number | string | null;
  ieps_quota_cents: number | string | null;
  ieps_quota_measure: IepsQuotaMeasure | null;
  next_change_on: string | null;
};

const num = (value: number | string | null) => (value === null ? null : Number(value));

export async function readTaxProfiles(
  supabase: RemoteClient,
): Promise<{ data: TaxProfile[]; error: null } | { data: null; error: { message: string; code?: string } }> {
  const [profiles, current] = await Promise.all([
    supabase.from("tax_profiles").select(PROFILE_COLUMNS).order("code").returns<ProfileRow[]>(),
    supabase.from("tax_profile_current_rates").select(CURRENT_COLUMNS).returns<CurrentRow[]>(),
  ]);
  if (profiles.error) return { data: null, error: profiles.error };
  if (current.error) return { data: null, error: current.error };
  const byProfile = new Map(current.data.map((row) => [row.tax_profile_id, row]));
  return {
    data: profiles.data.map((row) => {
      const rate = byProfile.get(row.id);
      const quota = num(rate?.ieps_quota_cents ?? null);
      return {
        id: row.id,
        code: row.code,
        nameEs: row.name_es,
        ivaTreatment: rate?.iva_treatment ?? null,
        ivaRate: num(rate?.iva_rate ?? null),
        iepsRate: num(rate?.ieps_rate ?? null),
        iepsQuotaCents: quota && quota > 0 ? quota : null,
        iepsQuotaMeasure: rate?.ieps_quota_measure ?? null,
        validFrom: rate?.valid_from ?? null,
        nextChangeOn: rate?.next_change_on ?? null,
        satProductCode: row.sat_product_code,
        satTaxObject: row.sat_tax_object,
        isDefault: row.is_default_for_new_products,
        validatedAt: row.validated_at,
        validationNotes: row.validation_notes,
        notes: row.notes,
        isActive: row.is_active,
      };
    }),
    error: null,
  };
}

/** Día de operación de la tienda (America/Cancun) en formato AAAA-MM-DD. */
export function storeToday(timeZone = "America/Cancun"): string {
  return new Date().toLocaleDateString("en-CA", { timeZone });
}
