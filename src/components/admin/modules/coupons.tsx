"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useDemoSession } from "@/components/admin/demo/demo-session";
import { Badge } from "@/components/admin/ui/badge";
import { Button } from "@/components/admin/ui/button";
import { DataTable, type Column } from "@/components/admin/ui/data-table";
import { Drawer } from "@/components/admin/ui/drawer";
import { SelectField, Switch, TextareaField, TextField } from "@/components/admin/ui/form";
import { Card, EmptyState, Notice } from "@/components/admin/ui/layout";
import { Link } from "@/i18n/navigation";
import { formatDate } from "@/lib/admin/format";
import { can } from "@/lib/admin/permissions";
import { cancunInstant, type CouponLifecycle, type DiscountType } from "@/lib/business-rules";
import { couponsService, useServiceAction, useServiceQuery, type CouponRow } from "@/services/admin";
import { Loading, ModuleFrame, RuleError, useMoney } from "./shared";

const LIFECYCLE_TONE: Record<CouponLifecycle, "success" | "info" | "neutral" | "warning" | "danger"> = {
  active: "success",
  scheduled: "info",
  expired: "neutral",
  inactive: "neutral",
  exhausted: "warning",
};

export function CouponsView() {
  const t = useTranslations("Admin");
  const locale = useLocale();
  const money = useMoney();
  const { role } = useDemoSession();
  const { data } = useServiceQuery(() => couponsService.listCoupons());
  const action = useServiceAction();
  const [creating, setCreating] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const detail = data?.find((row) => row.id === detailId) ?? null;

  const value = (row: CouponRow) =>
    row.discountType === "percentage"
      ? `${row.percentOff} %${row.maxDiscountCents ? ` · ${t("coupons.cap", { amount: money(row.maxDiscountCents) })}` : ""}`
      : row.discountType === "fixed_amount"
        ? money(row.amountOffCents)
        : t("coupons.types.free_delivery");

  const columns: Column<CouponRow>[] = [
    {
      key: "code",
      header: t("coupons.colCode"),
      cell: (row) => (
        <div>
          <button type="button" onClick={() => setDetailId(row.id)} className="font-mono text-sm font-semibold text-ocean-950 hover:text-lagoon-600 hover:underline">{row.code}</button>
          <p className="text-xs text-ocean-900/55">{row.description}</p>
        </div>
      ),
    },
    { key: "value", header: t("coupons.colValue"), cell: value },
    { key: "min", header: t("coupons.colMin"), align: "right", hideBelow: "md", cell: (row) => money(row.minItemsSubtotalCents) },
    {
      key: "validity",
      header: t("coupons.colValidity"),
      hideBelow: "lg",
      cell: (row) => `${row.startsAt ? formatDate(row.startsAt, locale) : "—"} – ${row.endsAt ? formatDate(row.endsAt, locale) : "—"}`,
    },
    { key: "uses", header: t("coupons.colUses"), align: "right", hideBelow: "sm", cell: (row) => `${row.usedCount} / ${row.maxRedemptions ?? "∞"}` },
    { key: "state", header: t("coupons.colState"), cell: (row) => <Badge tone={LIFECYCLE_TONE[row.lifecycle]}>{t(`coupons.lifecycle.${row.lifecycle}`)}</Badge> },
    {
      key: "active",
      header: t("catalog.colActive"),
      cell: (row) => (
        <Switch hideLabel label={t("catalog.activeLabel", { name: row.code })} checked={row.isActive} disabled={!can(role, "coupons.write")}
          onChange={(next) => action.run(() => couponsService.setCouponActive(row.id, next))} />
      ),
    },
  ];

  return (
    <ModuleFrame
      module="coupons"
      notice={<Notice>{t("coupons.rulesNote")}</Notice>}
      actions={can(role, "coupons.write") && <Button icon="plus" onClick={() => setCreating(true)}>{t("coupons.new")}</Button>}
    >
      <RuleError error={action.error} />
      <Card padded={false}>
        {!data ? <Loading /> : (
          <DataTable caption={t("modules.coupons.title")} columns={columns} rows={data} rowKey={(row) => row.id}
            empty={<EmptyState icon="coupons" title={t("common.noResults")} />} />
        )}
      </Card>
      {creating && <CouponForm onClose={() => setCreating(false)} />}
      {detail && (
        <Drawer open onClose={() => setDetailId(null)} title={detail.code} closeLabel={t("common.close")}>
          <h3 className="text-sm font-semibold">{t("coupons.redemptions")}</h3>
          {detail.redemptions.length === 0 ? (
            <p className="mt-2 text-sm text-ocean-900/60">{t("coupons.noRedemptions")}</p>
          ) : (
            <ul className="mt-2 space-y-2 text-sm">
              {detail.redemptions.map((item) => (
                <li key={item.orderNumber} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-shell-50 px-3.5 py-2.5">
                  <span>
                    <Link href={`/admin/orders/${item.orderNumber}`} className="font-semibold hover:underline">{item.orderNumber}</Link>
                    <span className="block text-xs text-ocean-900/60">{item.customerEmail}</span>
                  </span>
                  <span className="text-right">
                    −{money(item.discountCents)}
                    <span className="block text-xs text-ocean-900/60">{t(`coupons.redemption.${item.status}`)}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Drawer>
      )}
    </ModuleFrame>
  );
}

function CouponForm({ onClose }: { onClose: () => void }) {
  const t = useTranslations("Admin");
  const action = useServiceAction();
  const [code, setCode] = useState("");
  const [description, setDescription] = useState("");
  const [type, setType] = useState<DiscountType>("percentage");
  const [amount, setAmount] = useState("");
  const [cap, setCap] = useState("");
  const [min, setMin] = useState("0");
  const [starts, setStarts] = useState("");
  const [ends, setEnds] = useState("");
  const [maxUses, setMaxUses] = useState("");
  const [active, setActive] = useState(true);

  const cents = (value: string) => (value.trim() ? Math.round(Number(value.replace(",", ".")) * 100) : null);
  const integer = (value: string) => (value.trim() ? Number.parseInt(value, 10) : null);

  const submit = async () => {
    const result = await action.run(() =>
      couponsService.createCoupon({
        code,
        description,
        discountType: type,
        percentOff: type === "percentage" ? Number(amount.replace(",", ".")) : null,
        amountOffCents: type === "fixed_amount" ? cents(amount) : null,
        maxDiscountCents: type === "percentage" ? cents(cap) : null,
        minItemsSubtotalCents: cents(min) ?? 0,
        startsAt: starts ? cancunInstant(starts, "00:00") : null,
        endsAt: ends ? cancunInstant(ends, "23:59") : null,
        maxRedemptions: integer(maxUses),
        maxRedemptionsPerEmail: 1,
        isActive: active,
      }),
    );
    if (result.ok) onClose();
  };

  return (
    <Drawer open onClose={onClose} title={t("coupons.new")} closeLabel={t("common.close")}
      footer={<div className="flex gap-2"><Button onClick={submit} disabled={action.pending}>{t("common.save")}</Button><Button variant="secondary" onClick={onClose}>{t("common.cancel")}</Button></div>}>
      <div className="space-y-5">
        <TextField label={t("coupons.colCode")} hint={t("coupons.codeHint")} required value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} />
        <TextareaField label={t("coupons.description")} requirementLabel={t("common.optional")} value={description} onChange={(event) => setDescription(event.target.value)} rows={2} />
        <SelectField label={t("coupons.type")} value={type} onChange={(event) => setType(event.target.value as DiscountType)}>
          <option value="percentage">{t("coupons.types.percentage")}</option>
          <option value="fixed_amount">{t("coupons.types.fixed_amount")}</option>
        </SelectField>
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField label={type === "percentage" ? t("coupons.percent") : t("coupons.amountMxn")} inputMode="decimal" required value={amount} onChange={(event) => setAmount(event.target.value)} />
          {type === "percentage" && <TextField label={t("coupons.capMxn")} requirementLabel={t("common.optional")} inputMode="decimal" value={cap} onChange={(event) => setCap(event.target.value)} />}
          <TextField label={t("coupons.minMxn")} inputMode="decimal" value={min} onChange={(event) => setMin(event.target.value)} />
          <TextField label={t("coupons.maxUses")} requirementLabel={t("common.optional")} inputMode="numeric" value={maxUses} onChange={(event) => setMaxUses(event.target.value)} />
          <TextField label={t("coupons.starts")} type="date" value={starts} onChange={(event) => setStarts(event.target.value)} />
          <TextField label={t("coupons.ends")} type="date" value={ends} onChange={(event) => setEnds(event.target.value)} />
        </div>
        <p className="text-xs text-ocean-900/60">{t("coupons.perEmailNote")}</p>
        <Switch label={t("catalog.colActive")} checked={active} onChange={setActive} />
        <RuleError error={action.error} />
      </div>
    </Drawer>
  );
}
