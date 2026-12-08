/**
 * Importes del pedido (V2 4.4 y 6.5). Todo en centavos de MXN, enteros.
 * total = subtotal de artículos − descuento + tarifa de entrega.
 */

export type PricedLine = { id: string; unitPriceCents: number; quantity: number };

export function lineSubtotalCents(line: Pick<PricedLine, "unitPriceCents" | "quantity">): number {
  return line.unitPriceCents * line.quantity;
}

/**
 * Reparte el descuento proporcionalmente entre las líneas (6.5.3). El centavo
 * de redondeo que sobra se asigna a la línea de mayor importe para que la suma
 * cuadre exactamente.
 */
export function distributeDiscount(lines: PricedLine[], discountCents: number): Record<string, number> {
  const shares: Record<string, number> = {};
  const subtotal = lines.reduce((sum, line) => sum + lineSubtotalCents(line), 0);
  if (subtotal === 0 || discountCents <= 0) {
    for (const line of lines) shares[line.id] = 0;
    return shares;
  }
  let assigned = 0;
  for (const line of lines) {
    const share = Math.floor((discountCents * lineSubtotalCents(line)) / subtotal);
    shares[line.id] = share;
    assigned += share;
  }
  const largest = lines.reduce((best, line) => (lineSubtotalCents(line) > lineSubtotalCents(best) ? line : best));
  shares[largest.id] += discountCents - assigned;
  return shares;
}

export type OrderTotals = {
  itemsSubtotalCents: number;
  discountCents: number;
  /** `null` mientras la tarifa de entrega no esté definida en la configuración. */
  deliveryFeeCents: number | null;
  totalCents: number;
};

export function computeOrderTotals(input: {
  lines: PricedLine[];
  discountCents: number;
  deliveryFeeCents: number | null;
}): OrderTotals {
  const itemsSubtotalCents = input.lines.reduce((sum, line) => sum + lineSubtotalCents(line), 0);
  const discountCents = Math.min(input.discountCents, itemsSubtotalCents);
  return {
    itemsSubtotalCents,
    discountCents,
    deliveryFeeCents: input.deliveryFeeCents,
    totalCents: itemsSubtotalCents - discountCents + (input.deliveryFeeCents ?? 0),
  };
}
