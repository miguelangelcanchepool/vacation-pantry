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
import { formatDateTime, formatUsdApprox } from "@/lib/admin/format";
import { can } from "@/lib/admin/permissions";
import { approxUsdCents, type TaxTreatment } from "@/lib/business-rules";
import {
  settingsService,
  useServiceAction,
  useServiceQuery,
  type ExchangeRateRow,
  type TaxProfile,
} from "@/services/admin";
import { Detail, Loading, ModuleFrame, Pending, RuleError, useLocalized, useMoney } from "./shared";

export function StoreSettingsView() {
  const { data } = useServiceQuery(() => settingsService.getStoreSettings());
  return (
    <ModuleFrame module="store">
      {!data ? <Card><Loading /></Card> : <StoreSettingsForm key={data.settings.updatedAt} {...data} />}
    </ModuleFrame>
  );
}

function StoreSettingsForm({
  settings,
  updatedByName,
  slots,
  taxProfiles,
}: Awaited<ReturnType<typeof settingsService.getStoreSettings>>) {
  const t = useTranslations("Admin");
  const locale = useLocale();
  const text = useLocalized();
  const { role } = useDemoSession();
  const action = useServiceAction();
  const editable = can(role, "settings.write");
  const [form, setForm] = useState({
    minLeadHours: String(settings.minLeadHours),
    unpaidOrderExpiryHours: String(settings.unpaidOrderExpiryHours),
    substitutionResponseHours: String(settings.substitutionResponseHours),
    deliveryFee: settings.deliveryFeeCents === null ? "" : (settings.deliveryFeeCents / 100).toFixed(2),
    deliveryFeeTaxProfileId: settings.deliveryFeeTaxProfileId ?? "",
    transferWhatsappNumber: settings.transferWhatsappNumber ?? "",
    instructionsEs: settings.bankTransferInstructions.es,
    instructionsEn: settings.bankTransferInstructions.en,
    orderNumberPrefix: settings.orderNumberPrefix,
  });
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) => setForm({ ...form, [key]: event.target.value });

  const submit = () =>
    action.run(() =>
      settingsService.updateStoreSettings({
        minLeadHours: Number(form.minLeadHours),
        unpaidOrderExpiryHours: Number(form.unpaidOrderExpiryHours),
        substitutionResponseHours: Number(form.substitutionResponseHours),
        deliveryFeeCents: form.deliveryFee.trim() ? Math.round(Number(form.deliveryFee.replace(",", ".")) * 100) : null,
        deliveryFeeTaxProfileId: form.deliveryFeeTaxProfileId || null,
        transferWhatsappNumber: form.transferWhatsappNumber.trim() || null,
        bankTransferInstructions: { es: form.instructionsEs, en: form.instructionsEn },
        orderNumberPrefix: form.orderNumberPrefix,
      } satisfies Parameters<typeof settingsService.updateStoreSettings>[0]),
    );

  return (
    <form noValidate onSubmit={(event) => { event.preventDefault(); submit(); }} className="space-y-6">
      <Card title={t("settings.general")}>
        <dl className="grid gap-5 sm:grid-cols-3">
          <Detail label={t("settings.businessName")}><Pending>{t("settings.businessNamePending")}</Pending></Detail>
          <Detail label={t("settings.timezone")}>{settings.timezone}</Detail>
          <Detail label={t("settings.currency")}>{settings.baseCurrency} · {t("settings.usdReference")}</Detail>
          <Detail label={t("settings.pricesIncludeTax")}>{settings.pricesIncludeTax ? t("ui.yes") : t("ui.no")}</Detail>
          <Detail label={t("settings.updated")}>{formatDateTime(settings.updatedAt, locale)} · {updatedByName ?? "—"}</Detail>
        </dl>
      </Card>

      <Card title={t("settings.operation")} description={t("settings.operationHint")}>
        <div className="grid gap-5 sm:grid-cols-3">
          <TextField label={t("settings.minLeadHours")} hint={t("settings.minLeadHoursHint")} type="number" min={0} value={form.minLeadHours} onChange={set("minLeadHours")} disabled={!editable} />
          <TextField label={t("settings.unpaidExpiry")} hint={t("settings.unpaidExpiryHint")} type="number" min={1} value={form.unpaidOrderExpiryHours} onChange={set("unpaidOrderExpiryHours")} disabled={!editable} />
          <TextField label={t("settings.substitutionHours")} hint={t("settings.substitutionHoursHint")} type="number" min={1} value={form.substitutionResponseHours} onChange={set("substitutionResponseHours")} disabled={!editable} />
          <TextField label={t("settings.deliveryFee")} hint={t("settings.deliveryFeeHint")} inputMode="decimal" placeholder={t("ui.toBeDefined")} value={form.deliveryFee} onChange={set("deliveryFee")} disabled={!editable} />
          <SelectField label={t("settings.deliveryFeeTax")} value={form.deliveryFeeTaxProfileId} onChange={set("deliveryFeeTaxProfileId")} disabled={!editable} hint={t("settings.deliveryFeeTaxHint")}>
            <option value="">{t("ui.toBeDefined")}</option>
            {taxProfiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.code} · {profile.nameEs}</option>)}
          </SelectField>
          <TextField label={t("settings.orderPrefix")} value={form.orderNumberPrefix} onChange={set("orderNumberPrefix")} disabled={!editable} />
        </div>
      </Card>

      <Card title={t("settings.transfer")} description={t("settings.transferHint")}>
        <div className="grid gap-5">
          <TextField label={t("settings.whatsapp")} placeholder={t("ui.toBeDefined")} inputMode="tel" value={form.transferWhatsappNumber} onChange={set("transferWhatsappNumber")} disabled={!editable} />
          <div className="grid gap-5 lg:grid-cols-2">
            <TextareaField label={t("settings.instructionsEs")} placeholder={t("ui.toBeDefined")} value={form.instructionsEs} onChange={set("instructionsEs")} disabled={!editable} rows={4} />
            <TextareaField label={t("settings.instructionsEn")} placeholder={t("ui.toBeDefined")} value={form.instructionsEn} onChange={set("instructionsEn")} disabled={!editable} rows={4} />
          </div>
        </div>
      </Card>

      <Card title={t("settings.slots")} description={t("settings.slotsHint")}>
        <ul className="grid gap-3 sm:grid-cols-3">
          {slots.map((slot) => (
            <li key={slot.id} className="rounded-xl border border-ocean-900/10 px-4 py-3 text-sm">
              <p className="font-semibold">{text(slot.label)}</p>
              <p className="text-ocean-900/65">{slot.startTime}–{slot.endTime}</p>
            </li>
          ))}
        </ul>
      </Card>

      <RuleError error={action.error} />
      {editable && (
        <div className="flex gap-2">
          <Button type="submit" disabled={action.pending}>{t("common.save")}</Button>
        </div>
      )}
    </form>
  );
}

const TREATMENTS: TaxTreatment[] = ["taxed", "zero_rated", "exempt"];
const percent = (rate: number | null) => (rate === null ? null : `${Number((rate * 100).toFixed(4))} %`);

export function TaxProfilesView() {
  const t = useTranslations("Admin");
  const { role } = useDemoSession();
  const { data } = useServiceQuery(() => settingsService.listTaxProfiles());
  const action = useServiceAction();
  const [creating, setCreating] = useState(false);

  const columns: Column<TaxProfile & { productCount: number }>[] = [
    { key: "code", header: t("tax.code"), cell: (row) => <div><p className="font-mono font-semibold">{row.code}</p><p className="text-xs text-ocean-900/55">{row.nameEs}</p></div> },
    { key: "treatment", header: t("tax.treatment"), cell: (row) => (row.ivaTreatment ? t(`tax.treatments.${row.ivaTreatment}`) : <Pending>{t("tax.pendingAccountant")}</Pending>) },
    { key: "iva", header: t("tax.iva"), align: "right", cell: (row) => percent(row.ivaRate) ?? <Pending>{t("ui.toBeDefined")}</Pending> },
    { key: "ieps", header: t("tax.ieps"), align: "right", hideBelow: "md", cell: (row) => percent(row.iepsRate) ?? <Pending>{t("ui.toBeDefined")}</Pending> },
    { key: "sat", header: t("tax.sat"), hideBelow: "lg", cell: (row) => row.satProductCode ?? <Pending>{t("ui.toBeDefined")}</Pending> },
    { key: "products", header: t("tax.products"), align: "right", hideBelow: "sm", cell: (row) => row.productCount },
    {
      key: "active",
      header: t("catalog.colActive"),
      cell: (row) => (
        <Switch hideLabel label={t("catalog.activeLabel", { name: row.code })} checked={row.isActive} disabled={!can(role, "tax.write")}
          onChange={(value) => action.run(() => settingsService.setTaxProfileActive(row.id, value))} />
      ),
    },
  ];

  return (
    <ModuleFrame module="taxProfiles" notice={<Notice tone="warning">{t("tax.note")}</Notice>}
      actions={can(role, "tax.write") && <Button icon="plus" onClick={() => setCreating(true)}>{t("tax.new")}</Button>}>
      <RuleError error={action.error} />
      <Card padded={false}>
        {!data ? <Loading /> : <DataTable caption={t("modules.taxProfiles.title")} columns={columns} rows={data} rowKey={(row) => row.id} />}
        {data?.map((row) => row.notes && <p key={row.id} className="border-t border-ocean-900/[0.07] px-5 py-3 text-xs text-ocean-900/60"><span className="font-mono font-semibold">{row.code}:</span> {row.notes}</p>)}
      </Card>
      {creating && <TaxProfileForm onClose={() => setCreating(false)} />}
    </ModuleFrame>
  );
}

function TaxProfileForm({ onClose }: { onClose: () => void }) {
  const t = useTranslations("Admin");
  const action = useServiceAction();
  const [form, setForm] = useState({ code: "", nameEs: "", treatment: "", iva: "", ieps: "", iepsFixed: "", sat: "", notes: "" });
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) => setForm({ ...form, [key]: event.target.value });
  const rate = (value: string) => (value.trim() ? Number(value.replace(",", ".")) / 100 : null);

  const submit = async () => {
    const result = await action.run(() =>
      settingsService.createTaxProfile({
        code: form.code,
        nameEs: form.nameEs,
        ivaTreatment: (form.treatment || null) as TaxTreatment | null,
        ivaRate: rate(form.iva),
        iepsRate: rate(form.ieps),
        iepsFixedCentsPerUnit: form.iepsFixed.trim() ? Math.round(Number(form.iepsFixed.replace(",", ".")) * 100) : null,
        satProductCode: form.sat.trim() || null,
        notes: form.notes.trim() || null,
      }),
    );
    if (result.ok) onClose();
  };

  return (
    <Drawer open onClose={onClose} title={t("tax.new")} closeLabel={t("common.close")}
      footer={<div className="flex gap-2"><Button onClick={submit} disabled={action.pending}>{t("common.save")}</Button><Button variant="secondary" onClick={onClose}>{t("common.cancel")}</Button></div>}>
      <div className="space-y-5">
        <Notice tone="warning">{t("tax.formNote")}</Notice>
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField label={t("tax.code")} hint={t("tax.codeHint")} required value={form.code} onChange={(event) => setForm({ ...form, code: event.target.value.toUpperCase() })} />
          <TextField label={t("tax.name")} required value={form.nameEs} onChange={set("nameEs")} />
          <SelectField label={t("tax.treatment")} value={form.treatment} onChange={set("treatment")}>
            <option value="">{t("tax.pendingAccountant")}</option>
            {TREATMENTS.map((value) => <option key={value} value={value}>{t(`tax.treatments.${value}`)}</option>)}
          </SelectField>
          <TextField label={t("tax.ivaPercent")} inputMode="decimal" placeholder={t("ui.toBeDefined")} value={form.iva} onChange={set("iva")} />
          <TextField label={t("tax.iepsPercent")} inputMode="decimal" placeholder={t("ui.toBeDefined")} value={form.ieps} onChange={set("ieps")} />
          <TextField label={t("tax.iepsFixed")} inputMode="decimal" placeholder={t("ui.toBeDefined")} value={form.iepsFixed} onChange={set("iepsFixed")} />
          <TextField label={t("tax.sat")} placeholder={t("ui.toBeDefined")} value={form.sat} onChange={set("sat")} />
        </div>
        <TextareaField label={t("tax.notes")} requirementLabel={t("common.optional")} value={form.notes} onChange={set("notes")} rows={3} />
        <RuleError error={action.error} />
      </div>
    </Drawer>
  );
}

export function ExchangeRatesView() {
  const t = useTranslations("Admin");
  const locale = useLocale();
  const money = useMoney();
  const { role } = useDemoSession();
  const { data } = useServiceQuery(() => settingsService.listExchangeRates());
  const action = useServiceAction();
  const [value, setValue] = useState("");
  const [effective, setEffective] = useState("");
  const editable = can(role, "settings.write");

  const columns: Column<ExchangeRateRow>[] = [
    { key: "rate", header: t("exchange.rate"), cell: (row) => <span className="font-semibold tabular-nums">{row.mxnPerUnit.toFixed(4)}</span> },
    { key: "from", header: t("exchange.effectiveFrom"), cell: (row) => formatDateTime(row.effectiveFrom, locale) },
    { key: "source", header: t("exchange.source"), hideBelow: "md", cell: (row) => t(`exchange.sources.${row.source === "manual" ? "manual" : "other"}`) },
    { key: "by", header: t("exchange.setBy"), hideBelow: "lg", cell: (row) => row.setByName ?? "—" },
    {
      key: "state",
      header: t("exchange.state"),
      cell: (row) => (row.isCurrent ? <Badge tone="success">{t("exchange.current")}</Badge> : row.isScheduled ? <Badge tone="info">{t("exchange.scheduled")}</Badge> : <Badge tone="neutral">{t("exchange.previous")}</Badge>),
    },
  ];

  const submit = async () => {
    const effectiveFrom = effective ? new Date(`${effective}:00-05:00`).toISOString() : null;
    const result = await action.run(() => settingsService.addExchangeRate(Number(value.replace(",", ".")), effectiveFrom));
    if (result.ok) {
      setValue("");
      setEffective("");
    }
  };

  return (
    <ModuleFrame module="exchangeRates" notice={<Notice tone="warning">{t("exchange.note")}</Notice>}>
      <div className="grid gap-6 xl:grid-cols-[1fr_1.2fr]">
        <Card title={t("exchange.currentTitle")}>
          {!data ? <Loading /> : data.current ? (
            <div>
              <p className="font-display text-3xl font-medium tabular-nums text-ocean-950">{data.current.mxnPerUnit.toFixed(4)} <span className="text-base text-ocean-900/60">MXN = 1 USD</span></p>
              <p className="mt-2 text-sm text-ocean-900/65">
                {t("exchange.example", { mxn: money(100000), usd: formatUsdApprox(approxUsdCents(100000, data.current.mxnPerUnit), locale) })}
              </p>
            </div>
          ) : <EmptyState icon="exchange" title={t("exchange.none")} />}
        </Card>
        <Card title={t("exchange.newTitle")} description={t("exchange.newHint")}>
          <form noValidate onSubmit={(event) => { event.preventDefault(); submit(); }} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label={t("exchange.rateLabel")} inputMode="decimal" placeholder="0.0000" required value={value} onChange={(event) => setValue(event.target.value)} disabled={!editable} />
              <TextField label={t("exchange.effectiveFrom")} hint={t("exchange.effectiveHint")} type="datetime-local" value={effective} onChange={(event) => setEffective(event.target.value)} disabled={!editable} />
            </div>
            <RuleError error={action.error} />
            <Button type="submit" disabled={!editable || action.pending}>{t("exchange.add")}</Button>
          </form>
        </Card>
      </div>
      <Card title={t("exchange.history")} description={t("exchange.historyHint")} padded={false}>
        {!data ? <Loading /> : <DataTable caption={t("exchange.history")} columns={columns} rows={data.rows} rowKey={(row) => row.id} />}
      </Card>
    </ModuleFrame>
  );
}
