"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useDemoSession } from "@/components/admin/demo/demo-session";
import { Button } from "@/components/admin/ui/button";
import { DataTable, type Column } from "@/components/admin/ui/data-table";
import { Drawer } from "@/components/admin/ui/drawer";
import { FilterSelect, TextareaField, TextField } from "@/components/admin/ui/form";
import { Card, EmptyState, Notice } from "@/components/admin/ui/layout";
import { Link } from "@/i18n/navigation";
import { formatDateTime } from "@/lib/admin/format";
import { can } from "@/lib/admin/permissions";
import { PAYMENT_STATUSES } from "@/lib/admin/statuses";
import { paymentsService, useServiceAction, useServiceQuery, type PaymentRow } from "@/services/admin";
import { Detail, FilterBar, Loading, ModuleFrame, OrderStatusBadge, PaymentStatusBadge, RuleError, useMoney } from "./shared";

export function PaymentsView() {
  const t = useTranslations("Admin");
  const locale = useLocale();
  const money = useMoney();
  const { data } = useServiceQuery(() => paymentsService.listPayments());
  const [status, setStatus] = useState("all");
  const [provider, setProvider] = useState("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = data?.find((row) => row.id === selectedId) ?? null;

  const rows = (data ?? []).filter((row) => (status === "all" || row.status === status) && (provider === "all" || row.providerCode === provider));

  const columns: Column<PaymentRow>[] = [
    {
      key: "order",
      header: t("payments.colOrder"),
      cell: (row) => (
        <div>
          <Link href={`/admin/orders/${row.orderNumber}`} className="font-semibold hover:text-lagoon-600 hover:underline">{row.orderNumber}</Link>
          <p className="text-xs text-ocean-900/55">{row.customerName}</p>
        </div>
      ),
    },
    { key: "provider", header: t("payments.colProvider"), hideBelow: "md", cell: (row) => t(`payments.provider.${row.providerCode}`) },
    { key: "created", header: t("payments.colCreated"), hideBelow: "lg", cell: (row) => formatDateTime(row.createdAt, locale) },
    { key: "amount", header: t("payments.amount"), align: "right", cell: (row) => money(row.amountCents) },
    { key: "refunded", header: t("payments.refunded"), align: "right", hideBelow: "sm", cell: (row) => (row.refundedAmountCents ? `−${money(row.refundedAmountCents)}` : "—") },
    { key: "status", header: t("payments.colStatus"), cell: (row) => <PaymentStatusBadge status={row.status} /> },
    {
      key: "actions",
      header: t("common.actions"),
      cell: (row) => (
        <Button size="sm" variant="secondary" onClick={() => setSelectedId(row.id)}>
          {t("payments.manage")}
        </Button>
      ),
    },
  ];

  return (
    <ModuleFrame module="payments" notice={<Notice tone="warning">{t("payments.noRealPayments")}</Notice>}>
      <Card padded={false}>
        <FilterBar>
          <FilterSelect label={t("payments.colStatus")} value={status} onChange={(event) => setStatus(event.target.value)} className="sm:w-56">
            <option value="all">{`${t("payments.colStatus")}: ${t("common.all")}`}</option>
            {PAYMENT_STATUSES.map((value) => <option key={value} value={value}>{t(`status.payment.${value}`)}</option>)}
          </FilterSelect>
          <FilterSelect label={t("payments.colProvider")} value={provider} onChange={(event) => setProvider(event.target.value)} className="sm:w-56">
            <option value="all">{`${t("payments.colProvider")}: ${t("common.all")}`}</option>
            <option value="mercadopago">{t("payments.provider.mercadopago")}</option>
            <option value="bank_transfer">{t("payments.provider.bank_transfer")}</option>
          </FilterSelect>
        </FilterBar>
        {!data ? (
          <Loading />
        ) : (
          <DataTable caption={t("modules.payments.title")} columns={columns} rows={rows} rowKey={(row) => row.id}
            empty={<EmptyState icon="search" title={t("common.noResults")} text={t("common.noResultsText")} />} />
        )}
      </Card>
      {selected && <PaymentDrawer payment={selected} onClose={() => setSelectedId(null)} />}
    </ModuleFrame>
  );
}

function PaymentDrawer({ payment, onClose }: { payment: PaymentRow; onClose: () => void }) {
  const t = useTranslations("Admin");
  const locale = useLocale();
  const money = useMoney();
  const { role } = useDemoSession();
  const action = useServiceAction();
  const [reference, setReference] = useState("");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");

  const canVerify = payment.providerCode === "bank_transfer" && (payment.status === "pending" || payment.status === "in_process") && payment.orderStatus === "pending_payment";
  const canSimulate = payment.providerCode === "mercadopago" && (payment.status === "pending" || payment.status === "in_process") && payment.orderStatus === "pending_payment";
  const canRefund = payment.refundableCents > 0;

  const refund = async () => {
    const cents = Math.round(Number(amount.replace(",", ".")) * 100);
    const result = await action.run(() => paymentsService.createRefund(payment.id, cents, reason));
    if (result.ok) {
      setAmount("");
      setReason("");
    }
  };

  return (
    <Drawer open onClose={onClose} title={t("payments.drawerTitle", { order: payment.orderNumber })} closeLabel={t("common.close")}>
      <div className="space-y-6">
        <dl className="grid grid-cols-2 gap-4">
          <Detail label={t("payments.colProvider")}>{t(`payments.provider.${payment.providerCode}`)}</Detail>
          <Detail label={t("payments.colStatus")}><PaymentStatusBadge status={payment.status} /></Detail>
          <Detail label={t("payments.amount")}>{money(payment.amountCents)}</Detail>
          <Detail label={t("payments.captured")}>{money(payment.capturedAmountCents)}</Detail>
          <Detail label={t("payments.refunded")}>{money(payment.refundedAmountCents)}</Detail>
          <Detail label={t("payments.refundable")}>{money(payment.refundableCents)}</Detail>
          <Detail label={t("payments.orderStatus")}><OrderStatusBadge status={payment.orderStatus} /></Detail>
          {payment.orderPaymentDueAt && payment.orderStatus === "pending_payment" && (
            <Detail label={t("payments.dueAt")}>{formatDateTime(payment.orderPaymentDueAt, locale)}</Detail>
          )}
          {payment.transferReference && <Detail label={t("payments.reference")}>{payment.transferReference}</Detail>}
          {payment.verifiedByName && <Detail label={t("payments.verifiedBy")}>{payment.verifiedByName}</Detail>}
          {payment.providerPaymentId && <Detail label={t("payments.providerId")}>{payment.providerPaymentId}</Detail>}
          <Detail label={t("payments.proofChannel")}>{t(`substitutions.channels.${payment.proofChannel}`)}</Detail>
        </dl>

        <RuleError error={action.error} />

        {canVerify && (
          <section className="space-y-3 rounded-xl border border-ocean-900/10 p-4">
            <h3 className="text-sm font-semibold">{t("payments.verifyTitle")}</h3>
            <p className="text-xs text-ocean-900/60">{t("payments.verifyHint")}</p>
            <TextField label={t("payments.reference")} value={reference} onChange={(event) => setReference(event.target.value)} disabled={!can(role, "payments.verify")} />
            <Button disabled={!can(role, "payments.verify") || action.pending} onClick={() => action.run(() => paymentsService.verifyTransfer(payment.id, reference))}>
              {t("payments.verify")}
            </Button>
          </section>
        )}

        {canSimulate && (
          <section className="space-y-3 rounded-xl border border-dashed border-mango-400/60 bg-mango-100/40 p-4">
            <h3 className="text-sm font-semibold">{t("payments.simulateTitle")}</h3>
            <p className="text-xs text-ocean-900/70">{t("payments.simulateHint")}</p>
            <Button variant="secondary" icon="play" disabled={action.pending} onClick={() => action.run(() => paymentsService.simulateMercadoPagoApproval(payment.id))}>
              {t("payments.simulate")}
            </Button>
          </section>
        )}

        {canRefund && can(role, "refunds.create") && (
          <section className="space-y-3 rounded-xl border border-ocean-900/10 p-4">
            <h3 className="text-sm font-semibold">{t("payments.refundTitle")}</h3>
            <p className="text-xs text-ocean-900/60">{t("payments.refundHint", { max: money(payment.refundableCents) })}</p>
            <TextField label={t("payments.refundAmount")} inputMode="decimal" placeholder="0.00" value={amount} onChange={(event) => setAmount(event.target.value)} />
            <TextareaField label={t("orders.reason")} required value={reason} onChange={(event) => setReason(event.target.value)} rows={2} />
            <Button variant="danger" disabled={action.pending} onClick={refund}>{t("payments.refund")}</Button>
          </section>
        )}

        {payment.refunds.length > 0 && (
          <section>
            <h3 className="text-sm font-semibold">{t("payments.refunds")}</h3>
            <ul className="mt-2 space-y-2 text-sm">
              {payment.refunds.map((item) => (
                <li key={item.id} className="rounded-xl bg-shell-50 px-3.5 py-2.5">
                  <div className="flex justify-between gap-3"><span>{item.reason}</span><span className="tabular-nums">−{money(item.amountCents)}</span></div>
                  <p className="text-xs text-ocean-900/60">{formatDateTime(item.createdAt, locale)} · {item.requestedByName ?? "—"} · {t(`payments.refundStatus.${item.status}`)}</p>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section>
          <h3 className="text-sm font-semibold">{t("payments.history")}</h3>
          <ol className="mt-2 space-y-1.5 text-sm">
            {payment.history.map((change) => (
              <li key={change.id} className="flex flex-wrap justify-between gap-2">
                <span>{change.fromStatus ? `${t(`status.payment.${change.fromStatus}`)} → ` : ""}{t(`status.payment.${change.toStatus}`)}</span>
                <span className="text-xs text-ocean-900/60">{formatDateTime(change.createdAt, locale)} · {t(`payments.source.${change.source}`)}</span>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </Drawer>
  );
}
