"use client";

import { useState } from "react";
import { useAdminCan, useAdminRole } from "@/components/admin/runtime";
import { useLocale, useTranslations } from "next-intl";
import { Badge } from "@/components/admin/ui/badge";
import { Button, ButtonLink } from "@/components/admin/ui/button";
import { DataTable, type Column } from "@/components/admin/ui/data-table";
import { Drawer } from "@/components/admin/ui/drawer";
import { SelectField, TextareaField, TextField } from "@/components/admin/ui/form";
import { Icon } from "@/components/admin/ui/icon";
import { Card, EmptyState, Notice } from "@/components/admin/ui/layout";
import { Link } from "@/i18n/navigation";
import { formatDateTime, formatDay, formatTimeRange, formatUsdApprox } from "@/lib/admin/format";
import {
  approxUsdCents,
  checkSubstituteProposal,
  priceDifferenceCents,
  substituteLineTotal,
  manualTransitions,
  type OrderTransition,
} from "@/lib/business-rules";
import {
  ordersService,
  substitutionsService,
  useServiceAction,
  useServiceQuery,
  type OrderItem,
  isSupabaseMode,
} from "@/services/admin";
import {
  Detail,
  Loading,
  ModuleFrame,
  OrderStatusBadge,
  PaymentStatusBadge,
  Pending,
  RuleError,
  useLocalized,
  useMoney,
  ZoneLabel,
} from "./shared";

/**
 * Pedidos anteriores guardaban la estancia del huésped. El checkout actual ya
 * no la pide y guarda llegada = salida = fecha de entrega (la base las exige):
 * en ese caso no hay estancia que mostrar.
 */
function hasCapturedStay(order: { arrivalDate: string; departureDate: string; deliveryDate: string }): boolean {
  return !(order.arrivalDate === order.deliveryDate && order.departureDate === order.deliveryDate);
}

const ITEM_TONE = { pending: "neutral", purchased: "success", unavailable: "warning", substituted: "info", removed: "danger" } as const;

export function OrderDetailView({ orderNumber }: { orderNumber: string }) {
  const t = useTranslations("Admin");
  const locale = useLocale();
  const money = useMoney();
  const text = useLocalized();
  const role = useAdminRole();
  const adminCan = useAdminCan();
  const { data, loading } = useServiceQuery(() => ordersService.getOrderDetail(orderNumber), orderNumber);
  const action = useServiceAction();
  const [reasonFor, setReasonFor] = useState<OrderTransition | null>(null);
  const [reason, setReason] = useState("");
  const [substituteItem, setSubstituteItem] = useState<OrderItem | null>(null);
  const [notes, setNotes] = useState<string | null>(null);

  if (!data) {
    return (
      <ModuleFrame module="orders">
        {loading ? <Loading /> : <Card><EmptyState icon="orders" title={t("orders.notFound")} /></Card>}
      </ModuleFrame>
    );
  }

  const { order, items } = data;
  const transitions = manualTransitions(order.status, role);
  const operating = order.status === "preparing" || order.status === "awaiting_substitution_approval";
  const canOperate = adminCan("orders.operate");
  const openSubstitution = (item: OrderItem) => data.substitutions.find((request) => request.orderItemId === item.id && request.status === "pending");
  const usd = order.exchangeRateSnapshot ? approxUsdCents(order.totalCents, order.exchangeRateSnapshot) : null;

  const runTransition = async (transition: OrderTransition, withReason = "") => {
    const result = await action.run(() => ordersService.transitionOrder(order.id, transition.to, withReason));
    if (result.ok) {
      setReasonFor(null);
      setReason("");
    }
  };

  const transitionLabel = (transition: OrderTransition) =>
    t(`orders.transitions.${transition.from === "out_for_delivery" && transition.to === "ready_for_delivery" ? "retry" : transition.to}`);

  const itemColumns: Column<OrderItem>[] = [
    {
      key: "product",
      header: t("orders.colProduct"),
      cell: (item) => (
        <div className="min-w-48 whitespace-normal">
          <p className="font-medium">
            {item.substitutesItemId && <Icon name="substitutions" className="mr-1 inline size-3.5 text-lagoon-600" />}
            {text(item.productName)}
          </p>
          <p className="text-xs text-ocean-900/55">
            {text(item.unitLabel)} · {item.categoryNameEs}
            {item.substitutesItemId && ` · ${t("orders.replacementLine")}`}
          </p>
        </div>
      ),
    },
    { key: "qty", header: t("orders.colQty"), align: "right", cell: (item) => item.quantity },
    { key: "unit", header: t("orders.colUnitPrice"), align: "right", hideBelow: "md", cell: (item) => money(item.unitPriceCents) },
    {
      key: "total",
      header: t("orders.colLineTotal"),
      align: "right",
      cell: (item) => (
        <div>
          <p>{money(item.lineTotalCents)}</p>
          {item.lineDiscountCents > 0 && <p className="text-xs text-ocean-900/55">−{money(item.lineDiscountCents)}</p>}
        </div>
      ),
    },
    { key: "status", header: t("orders.colItemStatus"), cell: (item) => <Badge tone={ITEM_TONE[item.status]}>{t(`orders.itemStatus.${item.status}`)}</Badge> },
    {
      key: "actions",
      header: t("common.actions"),
      cell: (item) => {
        const open = openSubstitution(item);
        if (!operating || !canOperate || item.substitutesItemId || item.status === "substituted" || item.status === "removed") return <span className="text-xs text-ocean-900/40">—</span>;
        if (open) return <Link href="/admin/substitutions" className="text-xs font-semibold text-mango-700 hover:underline">{t("orders.awaitingCustomer")}</Link>;
        return (
          <div className="flex gap-1.5">
            {item.status !== "purchased" && (
              <Button size="sm" variant="secondary" onClick={() => action.run(() => ordersService.setItemStatus(order.id, item.id, "purchased"))}>
                {t("orders.markPurchased")}
              </Button>
            )}
            {item.status === "purchased" && (
              <Button size="sm" variant="ghost" onClick={() => action.run(() => ordersService.setItemStatus(order.id, item.id, "pending"))}>
                {t("orders.undo")}
              </Button>
            )}
            {item.status !== "purchased" && (
              <Button size="sm" variant="ghost" onClick={() => setSubstituteItem(item)}>
                {t("orders.notAvailable")}
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <ModuleFrame
      module="orders"
      actions={<ButtonLink href="/admin/orders" variant="secondary" icon="chevronLeft">{t("orders.backToList")}</ButtonLink>}
    >
      <Card>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="font-display text-2xl font-medium tracking-tight text-ocean-950">{order.orderNumber}</p>
            <p className="mt-1 text-sm text-ocean-900/60">
              {t("orders.placedAt", { date: formatDateTime(order.placedAt, locale) })} · {t(`orders.source.${order.source}`)} · {order.locale.toUpperCase()}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <OrderStatusBadge status={order.status} />
              <PaymentStatusBadge status={order.paymentStatus} />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {transitions.map((transition) =>
              transition.reasonRequired ? (
                <Button
                  key={transition.to}
                  variant={transition.to === "cancelled" ? "danger" : "secondary"}
                  onClick={() => {
                    action.clearError();
                    setReasonFor(transition);
                  }}
                >
                  {transitionLabel(transition)}
                </Button>
              ) : (
                <Button key={transition.to} onClick={() => runTransition(transition)} disabled={action.pending}>
                  {transitionLabel(transition)}
                </Button>
              ),
            )}
            {transitions.length === 0 && <p className="text-sm text-ocean-900/55">{t("orders.noActions")}</p>}
          </div>
        </div>
        {order.status === "pending_payment" && (
          <div className="mt-4">
            <Notice tone={data.isPaymentOverdue ? "warning" : "info"}>
              {data.isPaymentOverdue
                ? t("orders.paymentOverdue", { time: formatDateTime(order.paymentDueAt!, locale) })
                : t("orders.paymentDue", { time: formatDateTime(order.paymentDueAt!, locale) })}{" "}
              <Link href="/admin/payments" className="font-semibold underline">{t("orders.goToPayments")}</Link>
            </Notice>
          </div>
        )}
        {order.status === "preparing" && !data.allItemsResolved && (
          <p className="mt-4 text-sm text-ocean-900/60">{t("orders.readyHint")}</p>
        )}
        <div className="mt-4"><RuleError error={reasonFor ? null : action.error} /></div>
      </Card>

      <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <div className="space-y-6">
          <Card title={t("orders.items")} description={t("orders.itemsHint")} padded={false}>
            <DataTable caption={t("orders.items")} columns={itemColumns} rows={items} rowKey={(item) => item.id} />
            <dl className="space-y-2 border-t border-ocean-900/[0.07] px-5 py-4 text-sm">
              <div className="flex justify-between"><dt className="text-ocean-900/65">{t("orders.subtotal")}</dt><dd className="tabular-nums">{money(order.itemsSubtotalCents)}</dd></div>
              {order.discountCents > 0 && (
                <div className="flex justify-between">
                  <dt className="text-ocean-900/65">{t("orders.discount", { code: order.couponCodeSnapshot ?? "" })}</dt>
                  <dd className="tabular-nums">−{money(order.discountCents)}</dd>
                </div>
              )}
              <div className="flex justify-between">
                <dt className="text-ocean-900/65">{t("orders.deliveryFee")}</dt>
                <dd>{order.deliveryFeeCents === null ? <Pending>{t("ui.toBeDefined")}</Pending> : money(order.deliveryFeeCents)}</dd>
              </div>
              <div className="flex justify-between border-t border-ocean-900/[0.07] pt-2 font-semibold">
                <dt>{t("orders.total")}</dt>
                <dd className="tabular-nums">{money(order.totalCents)}</dd>
              </div>
              {order.taxIvaCents != null && (
                <p className="text-right text-xs text-ocean-900/55">
                  {t("orders.taxIncluded", { iva: money(order.taxIvaCents), ieps: money(order.taxIepsCents ?? 0) })}
                  {order.taxBaseCents != null && ` · ${t("orders.taxBase", { amount: money(order.taxBaseCents) })}`}
                </p>
              )}
              {usd !== null && <p className="text-right text-xs text-ocean-900/55">{t("orders.usdShown", { amount: formatUsdApprox(usd, locale), rate: order.exchangeRateSnapshot ?? "" })}</p>}
            </dl>
          </Card>

          {data.substitutions.length > 0 && (
            <Card title={t("orders.substitutions")} padded={false}
              actions={<Link href="/admin/substitutions" className="text-sm font-semibold text-lagoon-600 hover:underline">{t("orders.openModule")}</Link>}>
              <ul className="divide-y divide-ocean-900/[0.07]">
                {data.substitutions.map((request) => {
                  const original = items.find((item) => item.id === request.orderItemId);
                  return (
                    <li key={request.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-sm">
                      <div>
                        <p className="font-medium">
                          {text(original?.productName)} → {request.proposedName ? `${text(request.proposedName)} ×${request.proposedQuantity}` : t("substitutions.removeOnly")}
                        </p>
                        <p className="text-xs text-ocean-900/55">
                          {t("substitutions.difference")}: {money(request.priceDifferenceCents)} · {t("substitutions.expires")}: {formatDateTime(request.expiresAt, locale)}
                        </p>
                      </div>
                      <Badge tone={request.status === "pending" ? "warning" : request.status === "approved" ? "success" : "neutral"}>
                        {t(`substitutions.status.${request.status}`)}
                      </Badge>
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}

          <Card title={t("orders.history")}>
            <ol className="space-y-4">
              {data.history.map((entry) => (
                <li key={entry.id} className="flex gap-3">
                  <span className="mt-1.5 size-2 shrink-0 rounded-full bg-lagoon-500" aria-hidden="true" />
                  <div className="text-sm">
                    <p className="font-medium text-ocean-950">
                      {entry.fromStatus ? `${t(`status.order.${entry.fromStatus}`)} → ` : ""}
                      {t(`status.order.${entry.toStatus}`)}
                    </p>
                    <p className="text-xs text-ocean-900/60">
                      {formatDateTime(entry.createdAt, locale)} · {entry.actorName ?? t(`ui.actorSource.${entry.source}`)}
                    </p>
                    {entry.reason && <p className="mt-0.5 text-xs text-ocean-900/75">“{entry.reason}”</p>}
                  </div>
                </li>
              ))}
            </ol>
          </Card>
        </div>

        <div className="space-y-6">
          <Card title={t("orders.customerAndStay")}>
            <dl className="grid gap-4 sm:grid-cols-2">
              <Detail label={t("orders.customer")}>
                <Link href="/admin/customers" className="font-medium hover:text-lagoon-600 hover:underline">{order.customerName}</Link>
                <span className="block text-xs text-ocean-900/60">{order.customerEmail}</span>
                <span className="block text-xs text-ocean-900/60">{order.customerPhone}</span>
              </Detail>
              {order.guests !== null && <Detail label={t("orders.guests")}>{order.guests}</Detail>}
              <Detail label={t("orders.property")}>
                {order.propertyName}
                <span className="block text-xs text-ocean-900/60">{order.deliveryAddress}</span>
                {!isSupabaseMode() && <span className="block text-xs text-ocean-900/60"><ZoneLabel zone={order.zone} /></span>}
              </Detail>
              {hasCapturedStay(order) && (
                <Detail label={t("orders.stay")}>
                  {formatDay(order.arrivalDate, locale)} – {formatDay(order.departureDate, locale)}
                </Detail>
              )}
              {order.deliveryInstructions && <div className="sm:col-span-2"><Detail label={t("orders.instructions")}>{order.deliveryInstructions}</Detail></div>}
              {data.directoryEntry?.accessNotes && (
                <div className="sm:col-span-2">
                  <Detail label={t("orders.directoryNotes")}>
                    {data.directoryEntry.accessNotes}{" "}
                    <Link href="/admin/directory" className="text-xs font-semibold text-lagoon-600 hover:underline">{t("orders.openModule")}</Link>
                  </Detail>
                </div>
              )}
            </dl>
          </Card>

          <Card title={t("orders.delivery")}
            actions={<Link href="/admin/deliveries" className="text-sm font-semibold text-lagoon-600 hover:underline">{t("orders.openModule")}</Link>}>
            <dl className="grid gap-4 sm:grid-cols-2">
              <Detail label={t("orders.deliveryDate")}>
                {formatDay(order.deliveryDate, locale, true)}
                <span className="block text-xs text-ocean-900/60">
                  {text(order.deliverySlotLabel)} · {formatTimeRange(order.deliveryWindowStart, order.deliveryWindowEnd, locale)}
                </span>
              </Detail>
              <Detail label={t("orders.assignee")}>{data.assigneeName ?? <Pending>{t("deliveries.unassigned")}</Pending>}</Detail>
              {data.delivery?.dispatchedAt && <Detail label={t("orders.dispatchedAt")}>{formatDateTime(data.delivery.dispatchedAt, locale)}</Detail>}
              {data.delivery?.deliveredAt && <Detail label={t("orders.deliveredAt")}>{formatDateTime(data.delivery.deliveredAt, locale)}</Detail>}
              {data.delivery?.receivedByName && <Detail label={t("orders.receivedBy")}>{data.delivery.receivedByName}</Detail>}
            </dl>
          </Card>

          <Card title={t("orders.payments")} padded={false}
            actions={<Link href="/admin/payments" className="text-sm font-semibold text-lagoon-600 hover:underline">{t("orders.openModule")}</Link>}>
            <ul className="divide-y divide-ocean-900/[0.07]">
              {data.payments.map((payment) => (
                <li key={payment.id} className="px-5 py-3.5 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{t(`payments.provider.${payment.providerCode}`)}</span>
                    <PaymentStatusBadge status={payment.status} />
                  </div>
                  <p className="mt-1 text-xs text-ocean-900/60">
                    {t("payments.amount")}: {money(payment.amountCents)}
                    {payment.capturedAmountCents !== null && ` · ${t("payments.captured")}: ${money(payment.capturedAmountCents)}`}
                    {payment.refundedAmountCents > 0 && ` · ${t("payments.refunded")}: ${money(payment.refundedAmountCents)}`}
                  </p>
                </li>
              ))}
            </ul>
            {data.refunds.length > 0 && (
              <div className="border-t border-ocean-900/[0.07] px-5 py-3.5">
                <p className="text-xs font-semibold uppercase tracking-[0.08em] text-ocean-900/50">{t("payments.refunds")}</p>
                <ul className="mt-2 space-y-1.5 text-sm">
                  {data.refunds.map((refund) => (
                    <li key={refund.id} className="flex justify-between gap-3">
                      <span className="text-ocean-900/75">{refund.reason}</span>
                      <span className="tabular-nums">−{money(refund.amountCents)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Card>

          <Card title={t("orders.internalNotes")} description={t("orders.internalNotesHint")}>
            <TextareaField
              label={t("orders.internalNotes")}
              value={notes ?? order.internalNotes ?? ""}
              onChange={(event) => setNotes(event.target.value)}
              disabled={!canOperate}
              rows={3}
            />
            {canOperate && (
              <Button
                className="mt-3"
                variant="secondary"
                disabled={notes === null || action.pending}
                onClick={async () => {
                  const result = await action.run(() => ordersService.updateInternalNotes(order.id, notes ?? ""));
                  if (result.ok) setNotes(null);
                }}
              >
                {t("common.save")}
              </Button>
            )}
          </Card>
        </div>
      </div>

      <Drawer
        open={reasonFor !== null}
        onClose={() => setReasonFor(null)}
        title={reasonFor ? transitionLabel(reasonFor) : ""}
        closeLabel={t("common.close")}
        footer={
          <div className="flex gap-2">
            <Button variant={reasonFor?.to === "cancelled" ? "danger" : "primary"} disabled={action.pending} onClick={() => reasonFor && runTransition(reasonFor, reason)}>
              {t("common.confirm")}
            </Button>
            <Button variant="secondary" onClick={() => setReasonFor(null)}>{t("common.cancel")}</Button>
          </div>
        }
      >
        <div className="space-y-4">
          {reasonFor?.to === "cancelled" && (
            <Notice tone="warning">
              {data.payments.some((payment) => payment.status === "approved" || payment.status === "partially_refunded")
                ? t("orders.cancelWithRefund")
                : t("orders.cancelWithoutPayment")}
            </Notice>
          )}
          <TextareaField label={t("orders.reason")} required value={reason} onChange={(event) => setReason(event.target.value)} rows={3} />
          <RuleError error={reasonFor ? action.error : null} />
        </div>
      </Drawer>

      {substituteItem && (
        <SubstitutionDrawer
          orderId={order.id}
          item={substituteItem}
          onClose={() => setSubstituteItem(null)}
        />
      )}
    </ModuleFrame>
  );
}

/** Proponer un sustituto (de igual o menor importe) o solo retirar el artículo. */
function SubstitutionDrawer({ orderId, item, onClose }: { orderId: string; item: OrderItem; onClose: () => void }) {
  const t = useTranslations("Admin");
  const money = useMoney();
  const text = useLocalized();
  const { data: candidates } = useServiceQuery(() => substitutionsService.listSubstituteCandidates(item.id), item.id);
  const action = useServiceAction();
  const [productId, setProductId] = useState("");
  const [quantity, setQuantity] = useState("1");

  const selected = candidates?.find((product) => product.id === productId);
  const qty = Number(quantity);
  const proposedTotal = selected ? substituteLineTotal(selected.priceCents * qty, item.lineSubtotalCents, item.lineDiscountCents) : 0;
  const check = selected ? checkSubstituteProposal({ originalSubtotalCents: item.lineSubtotalCents, proposed: { unitPriceCents: selected.priceCents, quantity: qty } }) : null;

  const submit = async () => {
    const result = await action.run(() =>
      substitutionsService.proposeSubstitution({ orderId, itemId: item.id, proposedProductId: productId || null, quantity: qty }),
    );
    if (result.ok) onClose();
  };

  return (
    <Drawer
      open
      onClose={onClose}
      title={t("substitutions.proposeTitle")}
      closeLabel={t("common.close")}
      footer={
        <div className="flex gap-2">
          <Button onClick={submit} disabled={action.pending}>{t("substitutions.send")}</Button>
          <Button variant="secondary" onClick={onClose}>{t("common.cancel")}</Button>
        </div>
      }
    >
      <div className="space-y-5">
        <Notice>{t("substitutions.rulesNote")}</Notice>
        <dl className="grid grid-cols-2 gap-4 rounded-xl bg-shell-50 p-4">
          <Detail label={t("substitutions.original")}>{text(item.productName)} ×{item.quantity}</Detail>
          <Detail label={t("substitutions.originalAmount")}>{money(item.lineSubtotalCents)}</Detail>
        </dl>
        <SelectField label={t("substitutions.proposedProduct")} value={productId} onChange={(event) => setProductId(event.target.value)}>
          <option value="">{t("substitutions.removeOnlyOption")}</option>
          {(candidates ?? []).map((product) => (
            <option key={product.id} value={product.id}>
              {text(product.name)} · {text(product.unitLabel)} · {money(product.priceCents)}
            </option>
          ))}
        </SelectField>
        {selected && (
          <>
            <TextField label={t("substitutions.quantity")} type="number" min={1} max={99} value={quantity} onChange={(event) => setQuantity(event.target.value)} />
            <p className={`text-sm ${check?.ok ? "text-ocean-900/70" : "text-coral-600"}`}>
              {t("substitutions.proposedAmount", { amount: money(proposedTotal) })}{" "}
              {check?.ok ? t("substitutions.refundPreview", { amount: money(Math.max(0, -priceDifferenceCents(item.lineSubtotalCents, { unitPriceCents: selected.priceCents, quantity: qty }, item.lineDiscountCents))) }) : null}
            </p>
          </>
        )}
        <RuleError error={action.error} />
      </div>
    </Drawer>
  );
}
