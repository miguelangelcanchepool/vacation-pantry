/**
 * Periodos de los reportes, en fechas locales de Cancún (UTC−5 fijo).
 * El rango es inclusivo por fecha: [from 00:00, to + 1 día 00:00).
 */
import { addDays, cancunInstant } from "@/lib/business-rules/time";

export const PERIOD_PRESETS = ["today", "yesterday", "last7", "thisMonth", "lastMonth", "custom"] as const;
export type PeriodPreset = (typeof PERIOD_PRESETS)[number];

/** Máximo de días por consulta (un año): evita consultas desmedidas. */
export const MAX_PERIOD_DAYS = 366;

export type Period = { from: string; to: string };

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Días del periodo, contando ambos extremos. */
export function periodDays({ from, to }: Period): number {
  return Math.round((new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) / 86_400_000) + 1;
}

/** Periodo de un atajo, a partir de la fecha de hoy en Cancún. */
export function presetPeriod(preset: Exclude<PeriodPreset, "custom">, today: string): Period {
  switch (preset) {
    case "today":
      return { from: today, to: today };
    case "yesterday": {
      const day = addDays(today, -1);
      return { from: day, to: day };
    }
    case "last7":
      return { from: addDays(today, -6), to: today };
    case "thisMonth":
      return { from: `${today.slice(0, 7)}-01`, to: today };
    case "lastMonth": {
      const firstThisMonth = `${today.slice(0, 7)}-01`;
      const lastDay = addDays(firstThisMonth, -1);
      return { from: `${lastDay.slice(0, 7)}-01`, to: lastDay };
    }
  }
}

export type PeriodError = "invalidDate" | "inverted" | "tooLong";

/** Valida un periodo (fechas reales, from ≤ to, máximo un año). */
export function validatePeriod(period: Period): PeriodError | null {
  if (!isIsoDate(period.from) || !isIsoDate(period.to)) return "invalidDate";
  if (period.from > period.to) return "inverted";
  if (periodDays(period) > MAX_PERIOD_DAYS) return "tooLong";
  return null;
}

/** Instantes UTC del periodo: desde (inclusivo) y hasta (exclusivo). */
export function periodBounds(period: Period): { fromIso: string; toIsoExclusive: string } {
  return { fromIso: cancunInstant(period.from), toIsoExclusive: cancunInstant(addDays(period.to, 1)) };
}

/** Lista de fechas del periodo (para la gráfica diaria). */
export function periodDates(period: Period): string[] {
  const dates: string[] = [];
  for (let day = period.from; day <= period.to; day = addDays(day, 1)) dates.push(day);
  return dates;
}
