/**
 * Carrito ("tu despensa") guardado en el navegador (localStorage).
 *
 * - Solo guarda ids de producto y cantidades (ningún dato personal).
 * - Es solo la selección del visitante: al confirmar, la base de datos lee
 *   precios, disponibilidad e impuestos actuales y calcula el pedido (V2 7.2).
 */
export type CartLine = {
  itemId: string;
  quantity: number;
};

export type Cart = { lines: CartLine[] };

export const MAX_QUANTITY = 99;
const STORAGE_KEY = "vp-cart-v2";
/** Versión anterior (con servicios y paquetes): se descarta. */
const LEGACY_KEYS = ["vp-cart-v1"];
const EMPTY: Cart = { lines: [] };

const clamp = (n: number) => Math.max(0, Math.min(MAX_QUANTITY, Math.floor(n)));

function isValidLine(value: unknown): value is CartLine {
  if (!value || typeof value !== "object") return false;
  const line = value as Record<string, unknown>;
  return typeof line.itemId === "string" && typeof line.quantity === "number" && line.quantity > 0;
}

// ── Lectura con caché (useSyncExternalStore exige snapshots estables) ─────
let cachedRaw: string | null = null;
let cachedCart: Cart = EMPTY;
let legacyCleaned = false;

function read(): Cart {
  let raw: string | null = null;
  try {
    if (!legacyCleaned) {
      LEGACY_KEYS.forEach((key) => window.localStorage.removeItem(key));
      legacyCleaned = true;
    }
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return cachedCart;
  }
  if (raw === cachedRaw) return cachedCart;
  cachedRaw = raw;
  try {
    const parsed = raw ? JSON.parse(raw) : null;
    const lines = Array.isArray(parsed?.lines) ? parsed.lines.filter(isValidLine) : [];
    cachedCart = { lines };
  } catch {
    cachedCart = EMPTY;
  }
  return cachedCart;
}

const listeners = new Set<() => void>();

function write(cart: Cart) {
  const raw = JSON.stringify(cart);
  try {
    window.localStorage.setItem(STORAGE_KEY, raw);
  } catch {
    // Almacenamiento no disponible (modo privado): el carrito vive en memoria.
  }
  cachedRaw = raw;
  cachedCart = cart;
  listeners.forEach((l) => l());
}

export function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export const getSnapshot = read;
/** En el servidor no hay carrito: `null` significa "todavía cargando". */
export const getServerSnapshot = (): Cart | null => null;

// ── Operaciones ───────────────────────────────────────────────────────────

/** Agrega unidades sin rebasar 99 ni el máximo por pedido del producto (`limit`). */
export function addToCart(itemId: string, quantity: number, limit = MAX_QUANTITY) {
  const cart = read();
  const existing = cart.lines.find((l) => l.itemId === itemId);
  const capped = (n: number) => Math.min(clamp(n), limit);
  const lines = existing
    ? cart.lines.map((l) => (l.itemId === itemId ? { ...l, quantity: capped(l.quantity + quantity) } : l))
    : [...cart.lines, { itemId, quantity: capped(quantity) }];
  write({ lines: lines.filter((l) => l.quantity > 0) });
}

export function setLineQuantity(itemId: string, quantity: number) {
  const lines = read()
    .lines.map((l) => (l.itemId === itemId ? { ...l, quantity: clamp(quantity) } : l))
    .filter((l) => l.quantity > 0);
  write({ lines });
}

export function removeLine(itemId: string) {
  write({ lines: read().lines.filter((l) => l.itemId !== itemId) });
}

export function clearCart() {
  write(EMPTY);
}
