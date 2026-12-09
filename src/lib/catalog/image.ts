/**
 * URL pública de una foto del bucket `catalog` (V2 12.2: la base guarda la
 * ruta, la URL se arma aquí). Las URLs absolutas (demostración) se respetan.
 */
export function catalogImageUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  if (/^(https?:|blob:)/.test(path)) return path;
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, "");
  if (!base) return null;
  return `${base}/storage/v1/object/public/catalog/${path.split("/").map(encodeURIComponent).join("/")}`;
}
