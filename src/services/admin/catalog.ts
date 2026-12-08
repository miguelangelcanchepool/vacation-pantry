/**
 * Servicio de catálogo: productos y categorías. Cada presentación comercial es
 * un producto independiente (sin variantes). Sin fotografías: pendientes de
 * Storage.
 */
import { commitDemoChange } from "./_demo/db";
import { allowed, db, denied, notFound, snapshot, success } from "./core";
import type { Category, Product, ProductAvailability, ServiceResult, TaxProfile } from "./types";

export type ProductRow = Product & { category: Category | null; parentCategory: Category | null; taxProfile: TaxProfile | null };

export async function listProducts(): Promise<ProductRow[]> {
  const database = db();
  return snapshot(
    database.products.map((product) => {
      const category = database.categories.find((item) => item.id === product.categoryId) ?? null;
      const parentCategory = category?.parentId ? (database.categories.find((item) => item.id === category.parentId) ?? null) : category;
      return { ...product, category, parentCategory, taxProfile: database.taxProfiles.find((item) => item.id === product.taxProfileId) ?? null };
    }),
  );
}

export type CategoryRow = Category & { productCount: number; children: Array<Category & { productCount: number }> };

export async function listCategories(): Promise<CategoryRow[]> {
  const database = db();
  const count = (id: string) => database.products.filter((product) => product.categoryId === id).length;
  return snapshot(
    database.categories
      .filter((category) => category.parentId === null)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((category) => {
        const children = database.categories
          .filter((child) => child.parentId === category.id)
          .sort((a, b) => a.sortOrder - b.sortOrder)
          .map((child) => ({ ...child, productCount: count(child.id) }));
        return { ...category, children, productCount: count(category.id) + children.reduce((sum, child) => sum + child.productCount, 0) };
      }),
  );
}

export async function setProductAvailability(productId: string, availability: ProductAvailability): Promise<ServiceResult> {
  if (!allowed("catalog.write")) return denied();
  const product = db().products.find((item) => item.id === productId);
  if (!product) return notFound();
  commitDemoChange(`Producto ${product.name.es}: disponibilidad`, (_, now) => {
    const old = product.availability;
    product.availability = availability;
    product.updatedAt = now;
    return [{ action: "update", tableName: "products", recordId: product.id, recordLabel: product.name.es, oldData: { availability: old }, newData: { availability } }];
  });
  return success(undefined);
}

export async function setProductActive(productId: string, isActive: boolean): Promise<ServiceResult> {
  if (!allowed("catalog.write")) return denied();
  const product = db().products.find((item) => item.id === productId);
  if (!product) return notFound();
  commitDemoChange(`Producto ${product.name.es}: ${isActive ? "activado" : "desactivado"}`, (_, now) => {
    product.isActive = isActive;
    product.updatedAt = now;
    return [{ action: "update", tableName: "products", recordId: product.id, recordLabel: product.name.es, oldData: { is_active: !isActive }, newData: { is_active: isActive } }];
  });
  return success(undefined);
}

/** Cambiar el precio no afecta pedidos existentes (copia histórica en las líneas). */
export async function updateProductPrice(productId: string, priceCents: number): Promise<ServiceResult> {
  if (!allowed("prices.write")) return denied();
  const product = db().products.find((item) => item.id === productId);
  if (!product) return notFound();
  if (!Number.isInteger(priceCents) || priceCents <= 0) return { ok: false, code: "invalidValue" };
  commitDemoChange(`Producto ${product.name.es}: precio`, (_, now) => {
    const old = product.priceCents;
    product.priceCents = priceCents;
    product.updatedAt = now;
    return [{ action: "update", tableName: "products", recordId: product.id, recordLabel: product.name.es, oldData: { price_cents: old }, newData: { price_cents: priceCents } }];
  });
  return success(undefined);
}

export async function setCategoryActive(categoryId: string, isActive: boolean): Promise<ServiceResult> {
  if (!allowed("catalog.write")) return denied();
  const category = db().categories.find((item) => item.id === categoryId);
  if (!category) return notFound();
  commitDemoChange(`Categoría ${category.name.es}: ${isActive ? "activada" : "desactivada"}`, () => {
    category.isActive = isActive;
    return [{ action: "update", tableName: "categories", recordId: category.id, recordLabel: category.name.es, oldData: { is_active: !isActive }, newData: { is_active: isActive } }];
  });
  return success(undefined);
}
