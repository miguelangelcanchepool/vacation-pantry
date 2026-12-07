/**
 * Fotografías de las páginas (inicio y tienda).
 *
 * PROVISIONALES: provienen de Unsplash (Licencia Unsplash: uso comercial
 * gratuito, sin atribución obligatoria) y se sirven desde images.unsplash.com.
 * Se recomienda reemplazarlas por fotografía propia de Vacation Pantry;
 * basta con cambiar las URLs aquí (o apuntar a archivos en /public).
 * Las fotos de productos y categorías están en src/lib/catalog/demo-data.ts.
 */
const unsplash = (id: string) => `https://images.unsplash.com/${id}`;

export const homeImages = {
  hero: unsplash("photo-1760067537540-cc36c1700d7e"),
  sea: unsplash("photo-1720043792249-ce6ad74dda23"),
  benefits: unsplash("photo-1610832958506-aa56368176cf"),
} as const;

export const storeImages = {
  /** Bolsas de súper con fruta y pan: encabezado de la tienda. */
  banner: unsplash("photo-1588964895597-cfccd6e2dbf9"),
} as const;
