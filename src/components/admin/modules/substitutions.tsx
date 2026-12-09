"use client";

import { useState } from "react";
import { useAdminCan } from "@/components/admin/runtime";
import { useLocale, useTranslations } from "next-intl";
import { Badge } from "@/components/admin/ui/badge";
import { Button } from "@/components/admin/ui/button";
import { Drawer } from "@/components/admin/ui/drawer";
import { SelectField, TextareaField } from "@/components/admin/ui/form";
import { Card, EmptyState, Notice } from "@/components/admin/ui/layout";
import { Tabs } from "@/components/admin/ui/tabs";
import { Link } from "@/i18n/navigation";
import { formatDateTime } from "@/lib/admin/format";
import { hoursBetween, type ResponseChannel } from "@/lib/business-rules";
import { isSupabaseMode, substitutionsService, useServiceAction, useServiceQuery, type SubstitutionRow } from "@/services/admin";
import { Loading, ModuleFrame, RuleError, SimulationNotice, useLocalized, useMoney } from "./shared";

const CHANNELS: ResponseChannel[] = ["whatsapp", "phone", "email", "link"];

export function SubstitutionsView() {
  const t = useTranslations("Admin");
  const { data } = useServiceQuery(() => substitutionsService.listSubstitutions());
  const action = useServiceAction();
  const [responding, setResponding] = useState<SubstitutionRow | null>(null);
  const [jobResult, setJobResult] = useState<number | null>(null);

  const pending = (data?.rows ?? []).filter((row) => row.status === "pending");
  const resolved = (data?.rows ?? []).filter((row) => row.status !== "pending");

  const runJob = async () => {
    const result = await action.run(() => substitutionsService.runSubstitutionExpiryJob());
    if (result.ok) setJobResult(result.data.expired);
  };

  return (
    <ModuleFrame
      module="substitutions"
      // En Supabase el vencimiento lo hace la tarea programada (/api/cron/expire).
      actions={isSupabaseMode() ? undefined : <Button variant="secondary" icon="play" onClick={runJob} disabled={action.pending}>{t("substitutions.runExpiry")}</Button>}
      notice={<Notice>{t("substitutions.rulesNote")}</Notice>}
    >
      {jobResult !== null && (
        <SimulationNotice>
          {jobResult === 0 ? t("substitutions.expiryNone") : t("substitutions.expiryDone", { count: jobResult })} {t("orders.expiryNote")}
        </SimulationNotice>
      )}
      <RuleError error={action.error} />
      {!data ? (
        <Card><Loading /></Card>
      ) : (
        <Card padded={false}>
          <div className="px-5 pt-4">
            <Tabs
              label={t("modules.substitutions.title")}
              tabs={[
                {
                  id: "pending",
                  label: `${t("substitutions.tabPending")} (${pending.length})`,
                  content: <SubstitutionList rows={pending} now={data.now} onRespond={setResponding} />,
                },
                {
                  id: "resolved",
                  label: `${t("substitutions.tabResolved")} (${resolved.length})`,
                  content: <SubstitutionList rows={resolved} now={data.now} />,
                },
              ]}
            />
          </div>
        </Card>
      )}
      {responding && <ResponseDrawer row={responding} onClose={() => setResponding(null)} />}
    </ModuleFrame>
  );
}

function SubstitutionList({ rows, now, onRespond }: { rows: SubstitutionRow[]; now: string; onRespond?: (row: SubstitutionRow) => void }) {
  const t = useTranslations("Admin");
  const locale = useLocale();
  const money = useMoney();
  const text = useLocalized();
  const adminCan = useAdminCan();
  if (rows.length === 0) return <EmptyState icon="substitutions" title={t("substitutions.empty")} />;

  return (
    <ul className="-mx-5 divide-y divide-ocean-900/[0.07] border-t border-ocean-900/[0.07]">
      {rows.map((row) => {
        const minutesLeft = Math.round(hoursBetween(now, row.expiresAt) * 60);
        return (
          <li key={row.id} className="grid gap-3 px-5 py-4 lg:grid-cols-[1fr_auto] lg:items-center">
            <div className="min-w-0 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Link href={`/admin/orders/${row.orderNumber}`} className="font-semibold text-ocean-950 hover:text-lagoon-600 hover:underline">{row.orderNumber}</Link>
                <span className="text-ocean-900/60">· {row.customerName} · {row.customerPhone}</span>
                <Badge tone={row.isExpired ? "danger" : row.status === "pending" ? "warning" : row.status === "approved" ? "success" : "neutral"}>
                  {row.isExpired ? t("substitutions.expiredUnprocessed") : t(`substitutions.status.${row.status}`)}
                </Badge>
              </div>
              <p className="mt-1.5 text-ocean-950">
                <span className="text-ocean-900/60">{t("substitutions.original")}:</span> {text(row.item.productName)} ×{row.item.quantity} ({money(row.item.lineSubtotalCents)})
              </p>
              <p className="text-ocean-950">
                <span className="text-ocean-900/60">{t("substitutions.proposed")}:</span>{" "}
                {row.proposedName ? `${text(row.proposedName)} ×${row.proposedQuantity} (${money((row.proposedUnitPriceCents ?? 0) * (row.proposedQuantity ?? 0))})` : t("substitutions.removeOnly")}
                <span className="text-ocean-900/60"> · {t("substitutions.difference")}: {money(row.priceDifferenceCents)}</span>
              </p>
              <p className="mt-1 text-xs text-ocean-900/60">
                {t("substitutions.requestedBy", { name: row.requestedByName ?? "—", time: formatDateTime(row.requestedAt, locale) })}
                {" · "}
                {row.status === "pending"
                  ? row.isExpired
                    ? t("substitutions.expiredAt", { time: formatDateTime(row.expiresAt, locale) })
                    : t("substitutions.expiresIn", { minutes: minutesLeft, time: formatDateTime(row.expiresAt, locale) })
                  : row.respondedAt
                    ? t("substitutions.respondedVia", { channel: t(`substitutions.channels.${row.responseChannel ?? "link"}`), time: formatDateTime(row.respondedAt, locale) })
                    : t("substitutions.closedAt", { time: formatDateTime(row.expiresAt, locale) })}
              </p>
              {row.responseEvidence && <p className="mt-0.5 text-xs text-ocean-900/75">“{row.responseEvidence}”</p>}
            </div>
            {onRespond && row.status === "pending" && !row.isExpired && adminCan("orders.operate") && (
              <Button size="sm" onClick={() => onRespond(row)}>{t("substitutions.recordResponse")}</Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Registrar la decisión del cliente. Sin ella, nunca se sustituye. */
function ResponseDrawer({ row, onClose }: { row: SubstitutionRow; onClose: () => void }) {
  const t = useTranslations("Admin");
  const money = useMoney();
  const action = useServiceAction();
  const [decision, setDecision] = useState<"approved" | "rejected">("approved");
  const [channel, setChannel] = useState<ResponseChannel>("whatsapp");
  const [evidence, setEvidence] = useState("");
  const refund =
    decision === "approved" && row.proposedProductId
      ? Math.min(row.item.lineTotalCents, Math.max(0, -row.priceDifferenceCents))
      : row.item.lineTotalCents;

  const submit = async () => {
    const result = await action.run(() => substitutionsService.recordSubstitutionResponse({ requestId: row.id, decision, channel, evidence }));
    if (result.ok) onClose();
  };

  return (
    <Drawer open onClose={onClose} title={t("substitutions.responseTitle", { order: row.orderNumber })} closeLabel={t("common.close")}
      footer={<div className="flex gap-2"><Button onClick={submit} disabled={action.pending}>{t("common.save")}</Button><Button variant="secondary" onClick={onClose}>{t("common.cancel")}</Button></div>}>
      <div className="space-y-5">
        <SelectField label={t("substitutions.decision")} value={decision} onChange={(event) => setDecision(event.target.value as typeof decision)}>
          <option value="approved">{t("substitutions.decisionApproved")}</option>
          <option value="rejected">{t("substitutions.decisionRejected")}</option>
        </SelectField>
        <SelectField label={t("substitutions.channel")} value={channel} onChange={(event) => setChannel(event.target.value as ResponseChannel)}>
          {CHANNELS.map((value) => <option key={value} value={value}>{t(`substitutions.channels.${value}`)}</option>)}
        </SelectField>
        <TextareaField
          label={t("substitutions.evidence")}
          hint={t("substitutions.evidenceHint")}
          required={channel !== "link"}
          value={evidence}
          onChange={(event) => setEvidence(event.target.value)}
          rows={3}
        />
        <Notice>
          {decision === "approved" && row.proposedProductId ? t("substitutions.outcomeApproved") : t("substitutions.outcomeRemoved")}{" "}
          {refund > 0 && t("substitutions.outcomeRefund", { amount: money(refund) })}
        </Notice>
        <RuleError error={action.error} />
      </div>
    </Drawer>
  );
}
