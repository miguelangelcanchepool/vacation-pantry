"use client";

import { useState } from "react";
import { useAdminCan } from "@/components/admin/runtime";
import { useLocale, useTranslations } from "next-intl";
import { Button, buttonClasses } from "@/components/admin/ui/button";
import { DataTable, type Column } from "@/components/admin/ui/data-table";
import { Drawer } from "@/components/admin/ui/drawer";
import { FilterSelect, TextareaField, TextField } from "@/components/admin/ui/form";
import { Card, EmptyState, Notice } from "@/components/admin/ui/layout";
import { Link } from "@/i18n/navigation";
import { formatDateTime } from "@/lib/admin/format";
import { PAYMENT_STATUSES } from "@/lib/admin/statuses";
import { isSupabaseMode, paymentsService, useServiceAction, useServiceQuery, type ActionError, type PaymentRow, type PaymentWhatsApp } from "@/services/admin";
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
    <ModuleFrame module="payments" notice={isSupabaseMode() ? undefined : <Notice tone="warning">{t("payments.noRealPayments")}</Notice>}>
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
      {selected && <PaymentDrawer key={selected.id} payment={selected} onClose={() => setSelectedId(null)} />}
    </ModuleFrame>
  );
}

function PaymentDrawer({ payment, onClose }: { payment: PaymentRow; onClose: () => void }) {
  const t = useTranslations("Admin");
  const locale = useLocale();
  const money = useMoney();
  const adminCan = useAdminCan();
  const action = useServiceAction();
  const [reference, setReference] = useState("");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [received, setReceived] = useState("");
  const [bankReferences, setBankReferences] = useState<Record<string, string>>({});
  const whatsAppAction = useServiceAction();
  const [whatsApp, setWhatsApp] = useState<PaymentWhatsApp | null>(null);
  const [whatsAppBlocked, setWhatsAppBlocked] = useState(false);
  const live = isSupabaseMode();

  /** Prepara el mensaje (enlace de seguimiento adicional) y lo abre en WhatsApp. */
  const prepareWhatsApp = async (popup: Window | null) => {
    const result = await whatsAppAction.run(() => paymentsService.preparePaymentWhatsApp(payment.id));
    if (!result.ok) {
      popup?.close();
      return;
    }
    setWhatsApp(result.data);
    if (popup && result.data.whatsappUrl) {
      popup.opener = null;
      popup.location.replace(result.data.whatsappUrl);
      setWhatsAppBlocked(false);
    } else {
      popup?.close();
      setWhatsAppBlocked(Boolean(result.data.whatsappUrl));
    }
  };
  const toCents = (value: string) => Math.round(Number(value.replace(",", ".")) * 100);

  const canVerify = payment.providerCode === "bank_transfer" && (payment.status === "pending" || payment.status === "in_process") && payment.orderStatus === "pending_payment";
  const canSimulate = !live && payment.providerCode === "mercadopago" && (payment.status === "pending" || payment.status === "in_process") && payment.orderStatus === "pending_payment";
  const canRefund = payment.refundableCents > 0;
  const canNotifyWhatsApp =
    payment.providerCode === "bank_transfer" && payment.status === "approved" && payment.orderStatus !== "pending_payment" && payment.orderStatus !== "cancelled";

  /**
   * Aprobar la transferencia y, si con eso el pedido queda confirmado, abrir
   * WhatsApp con el aviso. La pestaña se abre en el mismo clic (los navegadores
   * bloquean las que se abren después de esperar al servidor) y se cierra si no
   * hay nada que enviar. Abrir o reabrir WhatsApp nunca vuelve a confirmar.
   */
  const verify = async () => {
    if (action.pending) return;
    const confirmsOrder = !live || toCents(received) === payment.amountCents;
    const popup = confirmsOrder ? window.open("", "_blank") : null;
    const result = await action.run(() => paymentsService.verifyTransfer(payment.id, reference, live ? toCents(received) : undefined));
    if (!result.ok || !confirmsOrder) {
      popup?.close();
      return;
    }
    await prepareWhatsApp(popup);
  };

  const refund = async () => {
    const cents = toCents(amount);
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
            {live && (
              <TextField
                label={t("payments.receivedAmount")}
                hint={t("payments.receivedHint", { total: money(payment.amountCents) })}
                inputMode="decimal"
                placeholder="0.00"
                value={received}
                onChange={(event) => setReceived(event.target.value)}
                disabled={!adminCan("payments.verify")}
              />
            )}
            <TextField label={t("payments.reference")} value={reference} onChange={(event) => setReference(event.target.value)} disabled={!adminCan("payments.verify")} />
            <Button disabled={!adminCan("payments.verify") || action.pending || (live && !(toCents(received) > 0))} onClick={verify}>
              {t("payments.verify")}
            </Button>
          </section>
        )}

        {(whatsApp || (canNotifyWhatsApp && adminCan("payments.verify"))) && (
          <WhatsAppNotice
            data={whatsApp}
            blocked={whatsAppBlocked}
            pending={whatsAppAction.pending}
            error={whatsAppAction.error}
            onPrepare={() => prepareWhatsApp(window.open("", "_blank"))}
          />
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

        {canRefund && adminCan("refunds.create") && (
          <section className="space-y-3 rounded-xl border border-ocean-900/10 p-4">
            <h3 className="text-sm font-semibold">{t("payments.refundTitle")}</h3>
            <p className="text-xs text-ocean-900/60">{t(live ? "payments.refundHintLive" : "payments.refundHint", { max: money(payment.refundableCents) })}</p>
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
                  {live && (item.status === "pending" || item.status === "processing") && adminCan("refunds.create") && (
                    <div className="mt-2 space-y-2 border-t border-ocean-900/10 pt-2">
                      {payment.providerCode === "bank_transfer" ? (
                        <>
                          <p className="text-xs text-ocean-900/60">{t("payments.refundBankHint")}</p>
                          <TextField
                            label={t("payments.refundBankReference")}
                            value={bankReferences[item.id] ?? ""}
                            onChange={(event) => setBankReferences((current) => ({ ...current, [item.id]: event.target.value }))}
                          />
                          <div className="flex flex-wrap gap-2">
                            <Button size="sm" disabled={action.pending} onClick={() => action.run(() => paymentsService.processRefund(item.id, bankReferences[item.id] ?? ""))}>
                              {t("payments.refundMarkDone")}
                            </Button>
                            <Button size="sm" variant="secondary" disabled={action.pending} onClick={() => action.run(() => paymentsService.failRefund(item.id))}>
                              {t("payments.refundMarkFailed")}
                            </Button>
                          </div>
                        </>
                      ) : (
                        <Button size="sm" disabled={action.pending} onClick={() => action.run(() => paymentsService.processRefund(item.id, null))}>
                          {t("payments.refundSendGateway")}
                        </Button>
                      )}
                    </div>
                  )}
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

/**
 * Aviso al cliente por WhatsApp tras confirmar el pago. Solo enlaces wa.me: el
 * personal pulsa Enviar. Si el navegador no abre WhatsApp o el teléfono no se
 * puede interpretar, queda el mensaje para copiarlo; el pedido no cambia.
 */
function WhatsAppNotice({
  data,
  blocked,
  pending,
  error,
  onPrepare,
}: {
  data: PaymentWhatsApp | null;
  blocked: boolean;
  pending: boolean;
  error: ActionError | null;
  onPrepare: () => void;
}) {
  const t = useTranslations("Admin");
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    if (!data) return;
    try {
      await navigator.clipboard.writeText(data.message);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section className="space-y-3 rounded-xl border border-lagoon-500/30 bg-lagoon-100/40 p-4">
      <h3 className="text-sm font-semibold">{t("payments.whatsapp.title")}</h3>
      <RuleError error={error} />
      {!data ? (
        <>
          <p className="text-xs text-ocean-900/70">{t("payments.whatsapp.prepareHint")}</p>
          <Button variant="secondary" disabled={pending} onClick={onPrepare}>
            {t("payments.whatsapp.prepare")}
          </Button>
        </>
      ) : (
        <>
          {!data.whatsappUrl && <Notice tone="warning">{t("payments.whatsapp.invalidPhone")}</Notice>}
          {data.whatsappUrl && blocked && <Notice tone="warning">{t("payments.whatsapp.blocked")}</Notice>}
          <TextareaField label={t("payments.whatsapp.message")} value={data.message} readOnly rows={7} onFocus={(event) => event.currentTarget.select()} />
          <div className="flex flex-wrap gap-2">
            {data.whatsappUrl && (
              <a href={data.whatsappUrl} target="_blank" rel="noopener noreferrer" className={buttonClasses("primary", "md")}>
                {t("payments.whatsapp.open")}
              </a>
            )}
            <Button variant="secondary" onClick={copy}>
              {copied ? t("payments.whatsapp.copied") : t("payments.whatsapp.copy")}
            </Button>
          </div>
          <p className="text-xs text-ocean-900/60">{t("payments.whatsapp.privacy")}</p>
        </>
      )}
    </section>
  );
}
