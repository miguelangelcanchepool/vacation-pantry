"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useAdminCan, useAdminRuntime } from "@/components/admin/runtime";
import { Badge } from "@/components/admin/ui/badge";
import { Button } from "@/components/admin/ui/button";
import { DataTable, type Column } from "@/components/admin/ui/data-table";
import { Drawer } from "@/components/admin/ui/drawer";
import { FilterSelect, SelectField, Switch, TextareaField, TextField } from "@/components/admin/ui/form";
import { Card, EmptyState, Notice } from "@/components/admin/ui/layout";
import { formatDateTime, formatDay, formatUsdApprox } from "@/lib/admin/format";
import { approxUsdCents, isDemoTaxProfileCode, type IepsQuotaMeasure, type TaxTreatment } from "@/lib/business-rules";
import {
  settingsService,
  useServiceAction,
  useServiceQuery,
  type ExchangeRateRow,
  type ProductTaxRow,
  type TaxProfileRow,
  type TaxRateInput,
} from "@/services/admin";
import { DeliveryPaymentSettings } from "./delivery-settings";
import { Detail, Loading, ModuleFrame, Pending, RuleError, useLocalized, useMoney } from "./shared";

export function StoreSettingsView() {
  const { data, error } = useServiceQuery(() => settingsService.getStoreSettings());
  const isLive = useAdminRuntime().mode === "supabase";
  return (
    <ModuleFrame module="store">
      <div className="space-y-6">
        {error ? <RuleError error={error} /> : !data ? <Card><Loading /></Card> : <StoreSettingsForm key={data.settings.updatedAt} {...data} />}
        {isLive && <DeliveryPaymentSettings />}
      </div>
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
  const can = useAdminCan();
  const isLive = useAdminRuntime().mode === "supabase";
  const action = useServiceAction();
  const editable = can("settings.write");
  const [form, setForm] = useState({
    minLeadHours: String(settings.minLeadHours),
    unpaidOrderExpiryHours: String(settings.unpaidOrderExpiryHours),
    substitutionResponseHours: String(settings.substitutionResponseHours),
    deliveryFee: settings.deliveryFeeCents === null ? "" : (settings.deliveryFeeCents / 100).toFixed(2),
    deliveryFeeTaxProfileId: settings.deliveryFeeTaxProfileId ?? "",
    deliverySatProductCode: settings.deliverySatProductCode ?? "",
    deliverySatUnitCode: settings.deliverySatUnitCode ?? "",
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
        deliverySatProductCode: form.deliverySatProductCode.trim() || null,
        deliverySatUnitCode: form.deliverySatUnitCode.trim() || null,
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
          <TextField label={t("settings.deliveryFee")} hint={t(isLive ? "settings.deliveryFeeHintLive" : "settings.deliveryFeeHint")} inputMode="decimal" placeholder={t("ui.toBeDefined")} value={form.deliveryFee} onChange={set("deliveryFee")} disabled={!editable} />
          <SelectField label={t("settings.deliveryFeeTax")} value={form.deliveryFeeTaxProfileId} onChange={set("deliveryFeeTaxProfileId")} disabled={!editable} hint={t("settings.deliveryFeeTaxHint")}>
            <option value="">{t("ui.toBeDefined")}</option>
            {taxProfiles
              .filter((profile) => (profile.isActive && !isDemoTaxProfileCode(profile.code)) || profile.id === form.deliveryFeeTaxProfileId)
              .map((profile) => <option key={profile.id} value={profile.id}>{profile.code} · {profile.nameEs}</option>)}
          </SelectField>
          {isLive && <TextField label={t("settings.deliverySatProduct")} hint={t("settings.deliverySatHint")} inputMode="numeric" maxLength={8} placeholder={t("ui.toBeDefined")} value={form.deliverySatProductCode} onChange={set("deliverySatProductCode")} disabled={!editable} />}
          {isLive && <TextField label={t("settings.deliverySatUnit")} maxLength={3} placeholder={t("ui.toBeDefined")} value={form.deliverySatUnitCode} onChange={set("deliverySatUnitCode")} disabled={!editable} />}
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

      {!isLive && <Card title={t("settings.slots")} description={t(slots ? "settings.slotsHint" : "settings.slotsPending")}>
        {slots && <ul className="grid gap-3 sm:grid-cols-3">
          {slots.map((slot) => (
            <li key={slot.id} className="rounded-xl border border-ocean-900/10 px-4 py-3 text-sm">
              <p className="font-semibold">{text(slot.label)}</p>
              <p className="text-ocean-900/65">{slot.startTime}–{slot.endTime}</p>
            </li>
          ))}
        </ul>}
      </Card>}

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
const TAX_OBJECTS = ["01", "02", "03", "04"];
const percent = (rate: number | null) => (rate === null ? null : `${Number((rate * 100).toFixed(4))} %`);
/** Tasa guardada (fracción) → texto en % para el formulario. */
const percentInput = (rate: number | null) => (rate === null ? "" : String(Number((rate * 100).toFixed(4))));
const parseRate = (value: string) => (value.trim() ? Number(value.replace(",", ".")) / 100 : 0);
const storeToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Cancun" });
const quotaText = (cents: number | null, measure: IepsQuotaMeasure | null, unitLabel: (measure: IepsQuotaMeasure) => string) =>
  cents && measure ? `$${(cents / 100).toFixed(4).replace(/0{1,2}$/, "")} / ${unitLabel(measure)}` : null;

export function TaxProfilesView() {
  const t = useTranslations("Admin");
  const locale = useLocale();
  const can = useAdminCan();
  const isLive = useAdminRuntime().mode === "supabase";
  const { data, error } = useServiceQuery(() => settingsService.listTaxProfiles());
  const action = useServiceAction();
  const [creating, setCreating] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = data?.find((row) => row.id === selectedId) ?? null;
  const unit = (measure: IepsQuotaMeasure) => t(`tax.measures.${measure}`);

  const columns: Column<TaxProfileRow>[] = [
    {
      key: "code",
      header: t("tax.code"),
      cell: (row) => (
        <div>
          <p className="font-mono font-semibold">{row.code}</p>
          <p className="text-xs text-ocean-900/55">{row.nameEs}</p>
          <div className="mt-1 flex flex-wrap gap-1">
            {row.isDefault && <Badge tone="accent">{t("tax.default")}</Badge>}
            {isDemoTaxProfileCode(row.code) && <Badge tone="warning">{t("tax.demo")}</Badge>}
            {isLive && !isDemoTaxProfileCode(row.code) && (row.validatedAt
              ? <Badge tone="success">{t("tax.validated")}</Badge>
              : <Badge tone="warning">{t("tax.pendingValidation")}</Badge>)}
          </div>
        </div>
      ),
    },
    { key: "treatment", header: t("tax.treatment"), cell: (row) => (row.ivaTreatment ? t(`tax.treatments.${row.ivaTreatment}`) : <Pending>{t("tax.noCurrentRate")}</Pending>) },
    { key: "iva", header: t("tax.iva"), align: "right", cell: (row) => percent(row.ivaRate) ?? "—" },
    {
      key: "ieps",
      header: t("tax.ieps"),
      align: "right",
      hideBelow: "md",
      cell: (row) => [row.iepsRate ? percent(row.iepsRate) : null, quotaText(row.iepsQuotaCents, row.iepsQuotaMeasure, unit)].filter(Boolean).join(" + ") || "—",
    },
    {
      key: "valid",
      header: t("tax.validFrom"),
      hideBelow: "lg",
      cell: (row) => (
        <div className="text-xs">
          <p>{row.validFrom ? formatDay(row.validFrom, locale) : "—"}</p>
          {row.nextChangeOn && <p className="text-lagoon-700">{t("tax.nextChange", { date: formatDay(row.nextChangeOn, locale) })}</p>}
        </div>
      ),
    },
    { key: "products", header: t("tax.products"), align: "right", hideBelow: "sm", cell: (row) => row.productCount ?? "—" },
    {
      key: "active",
      header: t("catalog.colActive"),
      cell: (row) => (
        <Switch hideLabel label={t("catalog.activeLabel", { name: row.code })} checked={row.isActive} disabled={!can("tax.write")}
          onChange={(value) => action.run(() => settingsService.setTaxProfileActive(row.id, value))} />
      ),
    },
    ...(isLive
      ? [{
          key: "manage",
          header: t("common.actions"),
          align: "right" as const,
          cell: (row: TaxProfileRow) => (
            <Button variant="ghost" size="sm" aria-label={t("tax.editLabel", { code: row.code })} onClick={() => setSelectedId(row.id)}>
              {can("tax.write") ? t("common.edit") : t("tax.view")}
            </Button>
          ),
        }]
      : []),
  ];

  return (
    <ModuleFrame module="taxProfiles" notice={<Notice tone="warning">{t(isLive ? "tax.noteLive" : "tax.note")}</Notice>}
      actions={isLive && can("tax.write") && <Button icon="plus" onClick={() => setCreating(true)}>{t("tax.new")}</Button>}>
      <div className="space-y-6">
        <RuleError error={action.error ?? error} />
        <Card padded={false}>
          {error ? null : !data ? <Loading /> : <DataTable caption={t("modules.taxProfiles.title")} columns={columns} rows={data} rowKey={(row) => row.id} />}
          {data?.map((row) => row.notes && <p key={row.id} className="border-t border-ocean-900/[0.07] px-5 py-3 text-xs text-ocean-900/60"><span className="font-mono font-semibold">{row.code}:</span> {row.notes}</p>)}
        </Card>
        {isLive && data && <ProductTaxCard profiles={data} />}
      </div>
      {creating && <TaxProfileCreate onClose={() => setCreating(false)} />}
      {selected && <TaxProfileManage key={selected.id} profile={selected} onClose={() => setSelectedId(null)} />}
    </ModuleFrame>
  );
}

type RateForm = { validFrom: string; treatment: TaxTreatment; iva: string; ieps: string; quota: string; measure: IepsQuotaMeasure; legalBasis: string };
const emptyRate = (): RateForm => ({ validFrom: storeToday(), treatment: "taxed", iva: "16", ieps: "", quota: "", measure: "liter", legalBasis: "" });
const rateInput = (form: RateForm): TaxRateInput => {
  const quota = form.quota.trim() ? Math.round(Number(form.quota.replace(",", ".")) * 1_000_000) / 10_000 : 0;
  return {
    validFrom: form.validFrom,
    ivaTreatment: form.treatment,
    ivaRate: form.treatment === "taxed" ? parseRate(form.iva) : 0,
    iepsRate: parseRate(form.ieps),
    iepsQuotaCents: quota > 0 ? quota : null,
    iepsQuotaMeasure: quota > 0 ? form.measure : null,
    legalBasis: form.legalBasis.trim() || null,
  };
};

/** Campos de una versión de tasa (IVA, IEPS ad valorem y cuota específica). */
function RateFields({ form, onChange }: { form: RateForm; onChange: (form: RateForm) => void }) {
  const t = useTranslations("Admin");
  const set = (key: keyof RateForm) => (event: { target: { value: string } }) => onChange({ ...form, [key]: event.target.value } as RateForm);
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <TextField label={t("tax.validFrom")} hint={t("tax.validFromHint")} type="date" min={storeToday()} required value={form.validFrom} onChange={set("validFrom")} />
      <SelectField label={t("tax.treatment")} value={form.treatment} onChange={set("treatment")}>
        {TREATMENTS.map((value) => <option key={value} value={value}>{t(`tax.treatments.${value}`)}</option>)}
      </SelectField>
      <TextField label={t("tax.ivaPercent")} inputMode="decimal" disabled={form.treatment !== "taxed"} value={form.treatment === "taxed" ? form.iva : "0"} onChange={set("iva")} />
      <TextField label={t("tax.iepsPercent")} hint={t("tax.iepsHint")} inputMode="decimal" placeholder="0" value={form.ieps} onChange={set("ieps")} />
      <TextField label={t("tax.iepsQuota")} hint={t("tax.iepsQuotaHint")} inputMode="decimal" placeholder="0.00" value={form.quota} onChange={set("quota")} />
      <SelectField label={t("tax.iepsMeasure")} value={form.measure} onChange={set("measure")} disabled={!form.quota.trim()}>
        <option value="liter">{t("tax.measures.liter")}</option>
        <option value="unit">{t("tax.measures.unit")}</option>
      </SelectField>
      <div className="sm:col-span-2">
        <TextField label={t("tax.legalBasis")} hint={t("tax.legalBasisHint")} requirementLabel={t("common.optional")} value={form.legalBasis} onChange={set("legalBasis")} />
      </div>
    </div>
  );
}

function ProfileFields({ form, onChange, codeLocked }: {
  form: { code: string; nameEs: string; sat: string; taxObject: string; notes: string };
  onChange: (form: { code: string; nameEs: string; sat: string; taxObject: string; notes: string }) => void;
  codeLocked: boolean;
}) {
  const t = useTranslations("Admin");
  const can = useAdminCan();
  const editable = can("tax.write");
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) => onChange({ ...form, [key]: event.target.value });
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <TextField label={t("tax.code")} hint={codeLocked ? t("tax.codeLocked") : t("tax.codeHintLive")} required value={form.code} disabled={codeLocked || !editable}
        onChange={(event) => onChange({ ...form, code: event.target.value.toUpperCase() })} />
      <TextField label={t("tax.name")} required value={form.nameEs} onChange={set("nameEs")} disabled={!editable} />
      <TextField label={t("tax.sat")} hint={t("tax.satHint")} inputMode="numeric" maxLength={8} placeholder={t("ui.toBeDefined")} value={form.sat} onChange={set("sat")} disabled={!editable} />
      <SelectField label={t("tax.taxObject")} value={form.taxObject} onChange={set("taxObject")} disabled={!editable}>
        <option value="">{t("ui.toBeDefined")}</option>
        {TAX_OBJECTS.map((value) => <option key={value} value={value}>{value} · {t(`tax.taxObjects.${value}`)}</option>)}
      </SelectField>
      <div className="sm:col-span-2">
        <TextareaField label={t("tax.notes")} requirementLabel={t("common.optional")} value={form.notes} onChange={set("notes")} rows={2} disabled={!editable} />
      </div>
    </div>
  );
}

/** Alta: datos del perfil y su primera tasa. */
function TaxProfileCreate({ onClose }: { onClose: () => void }) {
  const t = useTranslations("Admin");
  const action = useServiceAction();
  const [profile, setProfile] = useState({ code: "", nameEs: "", sat: "", taxObject: "02", notes: "" });
  const [rate, setRate] = useState<RateForm>(emptyRate);

  const submit = async () => {
    const result = await action.run(() =>
      settingsService.createTaxProfile({
        code: profile.code,
        nameEs: profile.nameEs,
        satProductCode: profile.sat.trim() || null,
        satTaxObject: profile.taxObject || null,
        notes: profile.notes.trim() || null,
        rate: rateInput(rate),
      }),
    );
    if (result.ok) onClose();
  };

  return (
    <Drawer open onClose={onClose} title={t("tax.new")} closeLabel={t("common.close")}
      footer={<div className="flex gap-2"><Button onClick={submit} disabled={action.pending}>{t("common.save")}</Button><Button variant="secondary" onClick={onClose}>{t("common.cancel")}</Button></div>}>
      <div className="space-y-5">
        <Notice tone="warning">{t("tax.formNoteLive")}</Notice>
        <ProfileFields form={profile} onChange={setProfile} codeLocked={false} />
        <h3 className="text-sm font-semibold">{t("tax.firstRate")}</h3>
        <RateFields form={rate} onChange={setRate} />
        <RuleError error={action.error} />
      </div>
    </Drawer>
  );
}

/** Edición: datos generales, tasas con vigencia, validación y predeterminado. */
function TaxProfileManage({ profile, onClose }: { profile: TaxProfileRow; onClose: () => void }) {
  const t = useTranslations("Admin");
  const locale = useLocale();
  const can = useAdminCan();
  const editable = can("tax.write");
  const action = useServiceAction();
  const rates = useServiceQuery(() => settingsService.listTaxRates(profile.id));
  const [general, setGeneral] = useState({
    code: profile.code,
    nameEs: profile.nameEs,
    sat: profile.satProductCode ?? "",
    taxObject: profile.satTaxObject ?? "",
    notes: profile.notes ?? "",
  });
  const [rate, setRate] = useState<RateForm>(() => ({ ...emptyRate(), treatment: profile.ivaTreatment ?? "taxed", iva: percentInput(profile.ivaRate) || "16" }));
  const [validationNotes, setValidationNotes] = useState(profile.validationNotes ?? "");
  const demo = isDemoTaxProfileCode(profile.code);
  const unit = (measure: IepsQuotaMeasure) => t(`tax.measures.${measure}`);

  const saveGeneral = () =>
    action.run(() =>
      settingsService.updateTaxProfile(profile.id, {
        nameEs: general.nameEs,
        satProductCode: general.sat.trim() || null,
        satTaxObject: general.taxObject || null,
        notes: general.notes.trim() || null,
      }),
    );

  return (
    <Drawer open onClose={onClose} title={t("tax.editTitle", { code: profile.code })} closeLabel={t("common.close")}>
      <div className="space-y-6">
        <RuleError error={action.error ?? rates.error} />
        {demo && <Notice tone="warning">{t("tax.demoNotice")}</Notice>}

        <section className="space-y-4">
          <ProfileFields form={general} onChange={setGeneral} codeLocked />
          {editable && <Button size="sm" onClick={saveGeneral} disabled={action.pending}>{t("tax.saveGeneral")}</Button>}
        </section>

        <section className="space-y-3 border-t border-ocean-900/10 pt-5">
          <h3 className="text-sm font-semibold">{t("tax.ratesTitle")}</h3>
          <p className="text-xs text-ocean-900/60">{t("tax.ratesHint")}</p>
          {!rates.data ? <Loading /> : rates.data.length === 0 ? <p className="text-sm text-coral-600">{t("tax.noCurrentRate")}</p> : (
            <ul className="divide-y divide-ocean-900/[0.07] rounded-xl border border-ocean-900/10">
              {rates.data.map((row) => (
                <li key={row.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">
                      {formatDay(row.validFrom, locale)} · {t(`tax.treatments.${row.ivaTreatment}`)} {percent(row.ivaRate)}
                      {row.iepsRate > 0 && ` · IEPS ${percent(row.iepsRate)}`}
                      {row.iepsQuotaCents && ` · ${quotaText(row.iepsQuotaCents, row.iepsQuotaMeasure, unit)}`}
                    </p>
                    <p className="text-xs text-ocean-900/55">{row.legalBasis ?? "—"} · {row.createdByName ?? t("tax.system")}</p>
                  </div>
                  <Badge tone={row.state === "current" ? "success" : row.state === "scheduled" ? "info" : "neutral"}>{t(`tax.rateStates.${row.state}`)}</Badge>
                  {editable && row.state === "scheduled" && (
                    <Button size="sm" variant="ghost" disabled={action.pending} onClick={() => action.run(() => settingsService.deleteTaxRate(row.id))}>
                      {t("tax.cancelRate")}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {editable && !demo && (
            <div className="space-y-3 rounded-xl border border-ocean-900/10 p-4">
              <h4 className="text-sm font-semibold">{t("tax.newRate")}</h4>
              <RateFields form={rate} onChange={setRate} />
              <Button size="sm" disabled={action.pending} onClick={() => action.run(() => settingsService.addTaxRate(profile.id, rateInput(rate)))}>
                {t("tax.scheduleRate")}
              </Button>
            </div>
          )}
        </section>

        {!demo && (
          <section className="space-y-3 border-t border-ocean-900/10 pt-5">
            <h3 className="text-sm font-semibold">{t("tax.validationTitle")}</h3>
            <p className="text-xs text-ocean-900/60">
              {profile.validatedAt ? t("tax.validatedOn", { date: formatDateTime(profile.validatedAt, locale) }) : t("tax.validationHint")}
            </p>
            <TextareaField label={t("tax.validationNotes")} requirementLabel={t("common.optional")} value={validationNotes} onChange={(event) => setValidationNotes(event.target.value)} rows={2} disabled={!editable} />
            {editable && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant={profile.validatedAt ? "secondary" : "primary"} disabled={action.pending}
                  onClick={() => action.run(() => settingsService.setTaxProfileValidated(profile.id, !profile.validatedAt, validationNotes.trim() || null))}>
                  {profile.validatedAt ? t("tax.reopenValidation") : t("tax.markValidated")}
                </Button>
                {!profile.isDefault && (
                  <Button size="sm" variant="secondary" disabled={action.pending || !profile.isActive} onClick={() => action.run(() => settingsService.setDefaultTaxProfile(profile.id))}>
                    {t("tax.makeDefault")}
                  </Button>
                )}
              </div>
            )}
          </section>
        )}
      </div>
    </Drawer>
  );
}

/** Clasificación fiscal del catálogo: perfil, revisión y datos CFDI por producto. */
function ProductTaxCard({ profiles }: { profiles: TaxProfileRow[] }) {
  const t = useTranslations("Admin");
  const { data, error } = useServiceQuery(() => settingsService.listProductTax());
  const [editing, setEditing] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "pending" | "blocked">("all");
  const rows = (data ?? []).filter((row) => filter === "all" || (filter === "pending" ? row.reviewStatus === "pending" : !row.sellable));
  const selected = data?.find((row) => row.id === editing) ?? null;

  const columns: Column<ProductTaxRow>[] = [
    { key: "product", header: t("tax.product"), cell: (row) => <div><p className="font-semibold">{row.nameEs}</p><p className="font-mono text-xs text-ocean-900/55">{row.sku ?? "—"}</p></div> },
    { key: "profile", header: t("tax.profile"), cell: (row) => <span className="font-mono text-sm">{row.taxProfileCode}</span> },
    { key: "review", header: t("tax.review"), cell: (row) => <Badge tone={row.reviewStatus === "validated" ? "success" : "warning"}>{t(`tax.reviewStates.${row.reviewStatus}`)}</Badge> },
    { key: "sellable", header: t("tax.sellable"), cell: (row) => <Badge tone={row.sellable ? "success" : "warning"}>{row.sellable ? t("ui.yes") : t("ui.no")}</Badge> },
    { key: "sat", header: t("tax.satCodes"), hideBelow: "lg", cell: (row) => [row.satProductCode, row.satUnitCode].filter(Boolean).join(" · ") || "—" },
    { key: "edit", header: t("common.actions"), align: "right", cell: (row) => <Button size="sm" variant="ghost" onClick={() => setEditing(row.id)}>{t("tax.classify")}</Button> },
  ];

  return (
    <Card title={t("tax.catalogTitle")} description={t("tax.catalogHint")} padded={false}>
      <div className="px-5 pb-3">
        <FilterSelect label={t("tax.filter")} value={filter} onChange={(event) => setFilter(event.target.value as typeof filter)} className="sm:w-64">
          <option value="all">{t("tax.filters.all")}</option>
          <option value="pending">{t("tax.filters.pending")}</option>
          <option value="blocked">{t("tax.filters.blocked")}</option>
        </FilterSelect>
      </div>
      <RuleError error={error} />
      {!data ? <Loading /> : <DataTable caption={t("tax.catalogTitle")} columns={columns} rows={rows} rowKey={(row) => row.id}
        empty={<EmptyState icon="search" title={t("common.noResults")} />} />}
      {selected && <ProductTaxDrawer key={selected.id} row={selected} profiles={profiles} onClose={() => setEditing(null)} />}
    </Card>
  );
}

function ProductTaxDrawer({ row, profiles, onClose }: { row: ProductTaxRow; profiles: TaxProfileRow[]; onClose: () => void }) {
  const t = useTranslations("Admin");
  const locale = useLocale();
  const can = useAdminCan();
  const editable = can("tax.write");
  const action = useServiceAction();
  const [form, setForm] = useState({
    taxProfileId: row.taxProfileId,
    reviewStatus: row.reviewStatus,
    reviewNotes: row.reviewNotes ?? "",
    sat: row.satProductCode ?? "",
    unit: row.satUnitCode ?? "",
    liters: row.iepsMeasurePerUnit === null ? "" : String(row.iepsMeasurePerUnit),
  });
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) => setForm({ ...form, [key]: event.target.value });
  const options = profiles.filter((profile) => (profile.isActive && !isDemoTaxProfileCode(profile.code)) || profile.id === row.taxProfileId);
  const chosen = profiles.find((profile) => profile.id === form.taxProfileId);

  const submit = async () => {
    const result = await action.run(() =>
      settingsService.updateProductTax(row.id, {
        taxProfileId: form.taxProfileId,
        reviewStatus: form.reviewStatus,
        reviewNotes: form.reviewNotes.trim() || null,
        satProductCode: form.sat.trim() || null,
        satUnitCode: form.unit.trim() || null,
        iepsMeasurePerUnit: form.liters.trim() ? Number(form.liters.replace(",", ".")) : null,
      }),
    );
    if (result.ok) onClose();
  };

  return (
    <Drawer open onClose={onClose} title={t("tax.classifyTitle", { name: row.nameEs })} closeLabel={t("common.close")}
      footer={editable ? <div className="flex gap-2"><Button onClick={submit} disabled={action.pending}>{t("common.save")}</Button><Button variant="secondary" onClick={onClose}>{t("common.cancel")}</Button></div> : undefined}>
      <div className="space-y-5">
        <Notice tone="warning">{t("tax.classifyNote")}</Notice>
        <SelectField label={t("tax.profile")} value={form.taxProfileId} onChange={set("taxProfileId")} disabled={!editable}>
          {options.map((profile) => <option key={profile.id} value={profile.id}>{profile.code} · {profile.nameEs}</option>)}
        </SelectField>
        {chosen && isDemoTaxProfileCode(chosen.code) && <p className="text-sm text-coral-600">{t("tax.demoAssigned")}</p>}
        {chosen?.iepsQuotaMeasure === "liter" && (
          <TextField label={t("tax.litersPerUnit")} hint={t("tax.litersPerUnitHint")} inputMode="decimal" required value={form.liters} onChange={set("liters")} disabled={!editable} />
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label={t("tax.satProduct")} hint={t("tax.satHint")} inputMode="numeric" maxLength={8} placeholder={chosen?.satProductCode ?? t("ui.toBeDefined")} value={form.sat} onChange={set("sat")} disabled={!editable} />
          <TextField label={t("tax.satUnit")} hint={t("tax.satUnitHint")} maxLength={3} placeholder={t("ui.toBeDefined")} value={form.unit} onChange={set("unit")} disabled={!editable} />
        </div>
        <SelectField label={t("tax.review")} value={form.reviewStatus} onChange={set("reviewStatus")} disabled={!editable}>
          <option value="pending">{t("tax.reviewStates.pending")}</option>
          <option value="validated">{t("tax.reviewStates.validated")}</option>
        </SelectField>
        <TextareaField label={t("tax.reviewNotes")} hint={t("tax.reviewNotesHint")} requirementLabel={t("common.optional")} value={form.reviewNotes} onChange={set("reviewNotes")} rows={3} disabled={!editable} />
        {row.reviewedAt && <p className="text-xs text-ocean-900/60">{t("tax.reviewedBy", { date: formatDateTime(row.reviewedAt, locale), name: row.reviewedByName ?? "—" })}</p>}
        <RuleError error={action.error} />
      </div>
    </Drawer>
  );
}

export function ExchangeRatesView() {
  const t = useTranslations("Admin");
  const locale = useLocale();
  const money = useMoney();
  const can = useAdminCan();
  const isLive = useAdminRuntime().mode === "supabase";
  const { data, error } = useServiceQuery(() => settingsService.listExchangeRates());
  const action = useServiceAction();
  const [value, setValue] = useState("");
  const [effective, setEffective] = useState("");
  const editable = can("settings.write");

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
    <ModuleFrame module="exchangeRates" notice={<Notice tone="warning">{t(isLive ? "exchange.noteLive" : "exchange.note")}</Notice>}>
      <RuleError error={error} />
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
