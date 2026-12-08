/**
 * Formato de fechas e importes del portal.
 * Todas las fechas se muestran en la zona del negocio (America/Cancun),
 * sin depender de la zona horaria del navegador ni del servidor.
 */
import { formatMoney } from "@/lib/money";

export const BUSINESS_TIME_ZONE = "America/Cancun";

const intlLocale = (locale: string) => (locale === "es" ? "es-MX" : "en-US");

/** Importe en centavos de MXN. */
export function formatCents(cents: number, locale: string): string {
  return formatMoney(cents, locale);
}

export function formatDate(value: string | Date, locale: string): string {
  return new Intl.DateTimeFormat(intlLocale(locale), {
    timeZone: BUSINESS_TIME_ZONE,
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(value));
}

export function formatDateTime(value: string | Date, locale: string): string {
  return new Intl.DateTimeFormat(intlLocale(locale), {
    timeZone: BUSINESS_TIME_ZONE,
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

/** "09:00–12:00" a partir de dos instantes. */
export function formatTimeRange(start: string | Date, end: string | Date, locale: string): string {
  const time = new Intl.DateTimeFormat(intlLocale(locale), {
    timeZone: BUSINESS_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${time.format(new Date(start))}–${time.format(new Date(end))}`;
}

/** Fecha de calendario (YYYY-MM-DD) sin desplazarla por zona horaria. */
export function formatDay(date: string, locale: string, withWeekday = false): string {
  return new Intl.DateTimeFormat(intlLocale(locale), {
    timeZone: BUSINESS_TIME_ZONE,
    weekday: withWeekday ? "short" : undefined,
    day: "numeric",
    month: "short",
    year: withWeekday ? undefined : "numeric",
  }).format(new Date(`${date}T12:00:00-05:00`));
}

export function formatTime(value: string | Date, locale: string): string {
  return new Intl.DateTimeFormat(intlLocale(locale), {
    timeZone: BUSINESS_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

/** Importe aproximado en USD (centavos), solo informativo. */
export function formatUsdApprox(cents: number, locale: string): string {
  return `≈ ${formatMoney(cents, locale, "USD")}`;
}
