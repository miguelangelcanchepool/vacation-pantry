/** Pedido tal como lo ve el cliente en su enlace privado (V2 11). */
export type CustomerOrderItem = {
  id: string;
  lineNumber: number;
  name: { es: string; en: string };
  unit: { es: string | null; en: string | null };
  imagePath: string | null;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
  status: "pending" | "purchased" | "unavailable" | "substituted" | "removed";
  substitutesItemId: string | null;
};

export type CustomerSubstitution = {
  id: string;
  orderItemId: string;
  status: "pending" | "approved" | "rejected" | "expired" | "cancelled";
  proposedName: { es: string | null; en: string | null };
  proposedUnit: { es: string | null; en: string | null };
  proposedQuantity: number | null;
  proposedUnitPriceCents: number | null;
  priceDifferenceCents: number;
  expiresAt: string;
};

export type CustomerOrder = {
  orderId: string;
  orderNumber: string;
  status:
    | "pending_payment"
    | "payment_confirmed"
    | "preparing"
    | "awaiting_substitution_approval"
    | "ready_for_delivery"
    | "out_for_delivery"
    | "delivered"
    | "cancelled";
  paymentStatus: string;
  locale: "es" | "en";
  customerName: string;
  propertyName: string;
  deliveryDate: string;
  slotLabel: { es: string; en: string };
  deliveryWindowStart: string;
  deliveryWindowEnd: string;
  itemsSubtotalCents: number;
  discountCents: number;
  deliveryFeeCents: number;
  totalCents: number;
  taxIvaCents: number;
  /** IEPS incluido (0 si no aplica o el pedido es anterior a la migración 2000). */
  taxIepsCents: number;
  couponCode: string | null;
  placedAt: string;
  paymentDueAt: string | null;
  paidAt: string | null;
  deliveredAt: string | null;
  cancelledAt: string | null;
  payment: { providerCode: string; status: string; proofChannel: string | null } | null;
  refundedCents: number;
  items: CustomerOrderItem[];
  substitutions: CustomerSubstitution[];
  history: Array<{ status: string; at: string }>;
};
