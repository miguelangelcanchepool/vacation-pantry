/**
 * Formato de importes. Todo el dinero se maneja en centavos (entero).
 * La moneda base es MXN; las monedas adicionales siguen pendientes de decisión.
 */
export function formatMoney(cents: number, locale: string, currency = "MXN"): string {
  return new Intl.NumberFormat(locale === "es" ? "es-MX" : "en-US", {
    style: "currency",
    currency,
    currencyDisplay: locale === "es" ? "symbol" : "code",
  }).format(cents / 100);
}
