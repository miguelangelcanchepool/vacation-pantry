/**
 * Fotografías del catálogo en el navegador (V2 12):
 *
 * 1. Convierte la imagen a WebP de máximo 1600 px de ancho (canvas, sin
 *    dependencias).
 * 2. Modo Supabase: la sube al bucket público `catalog` con la sesión del
 *    usuario y la llave publicable; las políticas de Storage exigen
 *    catalog.write. Se sube desde el navegador porque las Server Actions
 *    limitan el cuerpo a 1 MB.
 *    Modo demo: queda en memoria como URL temporal del navegador.
 * 3. El servicio del catálogo registra la ruta; si eso falla, el archivo se
 *    borra (`discardCatalogUpload`).
 */
import type { RuleCode } from "@/lib/business-rules";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { readSupabasePublicEnv } from "@/lib/supabase/env";
import { isSupabaseMode } from "./mode";
import type { ServiceResult } from "./types";

const BUCKET = "catalog";
const ACCEPTED = ["image/jpeg", "image/png", "image/webp", "image/avif"];
/** Límite del bucket (V2 12.1). */
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
/** Archivo original aceptado antes de convertir (fotos de teléfono). */
const MAX_SOURCE_BYTES = 20 * 1024 * 1024;
const MAX_WIDTH = 1600;

export const CATALOG_IMAGE_ACCEPT = ACCEPTED.join(",");

export type UploadedImage = { storagePath: string; width: number; height: number };

const fail = <T>(code: RuleCode): ServiceResult<T> => ({ ok: false, code });

async function toWebp(file: File): Promise<{ blob: Blob; width: number; height: number } | RuleCode> {
  if (!ACCEPTED.includes(file.type)) return "imageInvalid";
  if (file.size > MAX_SOURCE_BYTES) return "imageTooLarge";

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return "imageInvalid";
  }
  const scale = Math.min(1, MAX_WIDTH / bitmap.width);
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return "imageInvalid";
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.85));
  // Algunos navegadores no codifican WebP y devuelven PNG: se rechaza.
  if (!blob || blob.type !== "image/webp") return "imageInvalid";
  if (blob.size > MAX_UPLOAD_BYTES) return "imageTooLarge";
  return { blob, width, height };
}

/** Prepara y sube una foto a `{folder}/{ownerId}/{uuid}.webp`. */
export async function uploadCatalogImage(
  folder: "products" | "categories" | "villas",
  ownerId: string,
  file: File,
): Promise<ServiceResult<UploadedImage>> {
  const prepared = await toWebp(file);
  if (typeof prepared === "string") return fail(prepared);
  const { blob, width, height } = prepared;

  if (!isSupabaseMode()) return { ok: true, data: { storagePath: URL.createObjectURL(blob), width, height } };

  const storagePath = `${folder}/${ownerId}/${crypto.randomUUID()}.webp`;
  try {
    const { error } = await createSupabaseBrowserClient()
      .storage.from(BUCKET)
      .upload(storagePath, blob, { contentType: "image/webp", cacheControl: "31536000", upsert: false });
    if (error) return fail("uploadFailed");
  } catch {
    return fail("uploadFailed");
  }
  return { ok: true, data: { storagePath, width, height } };
}

/** Borra un archivo recién subido cuando no se pudo registrar en la base. */
export async function discardCatalogUpload(storagePath: string): Promise<void> {
  if (!isSupabaseMode()) {
    if (storagePath.startsWith("blob:")) URL.revokeObjectURL(storagePath);
    return;
  }
  try {
    await createSupabaseBrowserClient().storage.from(BUCKET).remove([storagePath]);
  } catch {
    // Queda un archivo sin registro; no afecta al catálogo.
  }
}

/** URL pública de una ruta del bucket (la base guarda la ruta, no la URL). */
export function catalogImageUrl(storagePath: string): string | null {
  if (storagePath.startsWith("blob:")) return storagePath;
  const env = readSupabasePublicEnv();
  if (!env) return null;
  const encoded = storagePath.split("/").map(encodeURIComponent).join("/");
  return `${env.url.replace(/\/$/, "")}/storage/v1/object/public/${BUCKET}/${encoded}`;
}
