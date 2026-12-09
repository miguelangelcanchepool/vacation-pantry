import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { catalogImageUrl } from "@/lib/catalog/image";
import { getStoreDataSource } from "@/lib/store/data-source";
import { createSupabasePublicClient } from "@/lib/supabase/public";

/**
 * Villas aliadas publicadas (V2 4.3, solo informativas). En modo Supabase se
 * leen de `partner_villas` (RLS: solo las publicadas); en la demostración
 * se usan los ejemplos de `src/content/partner-villas.ts`.
 */
export type PublicVilla = {
  id: string;
  name: string;
  location: { es: string; en: string };
  imageUrl: string | null;
  imageAlt: { es: string; en: string };
  websiteUrl: string | null;
};

/** `null` = modo demostración (usar los ejemplos). */
export async function listPublishedVillas(): Promise<PublicVilla[] | null> {
  "use cache";
  cacheTag("villas");
  cacheLife("minutes");

  if (getStoreDataSource() === "demo") return null;
  const { data, error } = await createSupabasePublicClient()
    .from("partner_villas")
    .select("id, name, location_es, location_en, image_path, image_alt_es, image_alt_en, website_url")
    .eq("is_published", true)
    .is("deleted_at", null)
    .order("sort_order")
    .order("name");
  if (error || !data) return [];
  return data.map((row) => ({
    id: String(row.id),
    name: String(row.name),
    location: { es: String(row.location_es), en: String(row.location_en) },
    imageUrl: catalogImageUrl(row.image_path as string | null),
    imageAlt: { es: String(row.image_alt_es), en: String(row.image_alt_en) },
    websiteUrl: (row.website_url as string | null) ?? null,
  }));
}
