/**
 * Utilidades de tiempo del negocio. Cancún (America/Cancun) usa UTC−5 todo el
 * año (sin horario de verano desde 2015), por eso el desfase es fijo. Si eso
 * cambiara, solo hay que ajustar este archivo.
 */
export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;
const CANCUN_OFFSET = "-05:00";

/** Instante (ISO, UTC) de una fecha y hora locales de Cancún: ("2026-12-07", "09:00"). */
export function cancunInstant(date: string, time = "00:00"): string {
  return new Date(`${date}T${time}:00${CANCUN_OFFSET}`).toISOString();
}

/** Fecha local de Cancún (YYYY-MM-DD) de un instante. */
export function cancunDate(instant: string | Date): string {
  const shifted = new Date(new Date(instant).getTime() - 5 * HOUR_MS);
  return shifted.toISOString().slice(0, 10);
}

/** Suma días a una fecha YYYY-MM-DD. */
export function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function addHours(instant: string, hours: number): string {
  return new Date(new Date(instant).getTime() + hours * HOUR_MS).toISOString();
}

export function hoursBetween(from: string, to: string): number {
  return (new Date(to).getTime() - new Date(from).getTime()) / HOUR_MS;
}
