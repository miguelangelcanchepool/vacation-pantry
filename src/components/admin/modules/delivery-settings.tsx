"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useAdminCan } from "@/components/admin/runtime";
import { Badge } from "@/components/admin/ui/badge";
import { Button } from "@/components/admin/ui/button";
import { SelectField, Switch, TextField } from "@/components/admin/ui/form";
import { Card, EmptyState, Notice } from "@/components/admin/ui/layout";
import { deliverySettingsService, useServiceAction, useServiceQuery } from "@/services/admin";
import { Loading, RuleError } from "./shared";

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

/**
 * Horarios de entrega, días sin entrega y métodos de pago (modo Supabase).
 * Sin horarios activos ni un método habilitado, la tienda no acepta pedidos.
 */
export function DeliveryPaymentSettings() {
  const t = useTranslations("Admin");
  const locale = useLocale();
  const can = useAdminCan();
  const editable = can("settings.write");
  const { data, error } = useServiceQuery(() => deliverySettingsService.getDeliverySettings(), "delivery-settings");
  const action = useServiceAction();

  const emptySlot = { code: "", labelEs: "", labelEn: "", startTime: "09:00", endTime: "12:00", weekdays: [...WEEKDAYS] as number[], maxOrders: "" };
  const [slot, setSlot] = useState(emptySlot);
  const [blackout, setBlackout] = useState({ date: "", reasonEs: "", reasonEn: "" });
  const weekdayName = (day: number) =>
    new Intl.DateTimeFormat(locale === "es" ? "es-MX" : "en-US", { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2024, 0, day)));

  if (error) return <RuleError error={error} />;
  if (!data) return <Card><Loading /></Card>;

  const createSlot = async () => {
    const result = await action.run(() =>
      deliverySettingsService.createSlot({
        code: slot.code,
        labelEs: slot.labelEs,
        labelEn: slot.labelEn,
        startTime: slot.startTime,
        endTime: slot.endTime,
        weekdays: slot.weekdays,
        maxOrders: slot.maxOrders.trim() ? Number(slot.maxOrders) : null,
      }),
    );
    if (result.ok) setSlot(emptySlot);
  };

  const addBlackout = async () => {
    const result = await action.run(() => deliverySettingsService.addBlackout(blackout.date, blackout.reasonEs, blackout.reasonEn));
    if (result.ok) setBlackout({ date: "", reasonEs: "", reasonEn: "" });
  };

  const activeSlots = data.slots.filter((item) => item.isActive).length;
  const enabledProviders = data.providers?.filter((item) => item.isEnabled).length ?? 0;

  return (
    <div className="space-y-6">
      {(activeSlots === 0 || (data.providers && enabledProviders === 0)) && (
        <Notice tone="warning">{t("deliverySettings.notReady")}</Notice>
      )}
      <RuleError error={action.error} />

      <Card title={t("deliverySettings.slotsTitle")} description={t("deliverySettings.slotsHint")}>
        {data.slots.length === 0 ? (
          <EmptyState icon="calendar" title={t("deliverySettings.noSlots")} />
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {data.slots.map((item) => (
              <li key={item.id} className="space-y-2 rounded-xl border border-ocean-900/10 px-4 py-3 text-sm">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-semibold">{locale === "en" ? item.labelEn : item.labelEs}</p>
                  <Badge tone={item.isActive ? "success" : "neutral"}>{item.isActive ? t("deliverySettings.active") : t("deliverySettings.inactive")}</Badge>
                </div>
                <p className="text-ocean-900/65">
                  {item.startTime}–{item.endTime} · {item.weekdays.map(weekdayName).join(", ")}
                </p>
                {item.maxOrders !== null && <p className="text-xs text-ocean-900/60">{t("deliverySettings.capacity", { count: item.maxOrders })}</p>}
                {editable && (
                  <Switch
                    label={t("deliverySettings.activeSwitch")}
                    checked={item.isActive}
                    disabled={action.pending}
                    onChange={(checked) => action.run(() => deliverySettingsService.setSlotActive(item.id, checked))}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
        {editable && (
          <div className="mt-6 space-y-4 border-t border-ocean-900/10 pt-5">
            <h3 className="text-sm font-semibold">{t("deliverySettings.newSlot")}</h3>
            <div className="grid gap-4 sm:grid-cols-3">
              <TextField label={t("deliverySettings.code")} hint={t("deliverySettings.codeHint")} value={slot.code} onChange={(event) => setSlot({ ...slot, code: event.target.value })} />
              <TextField label={t("deliverySettings.labelEs")} value={slot.labelEs} onChange={(event) => setSlot({ ...slot, labelEs: event.target.value })} />
              <TextField label={t("deliverySettings.labelEn")} value={slot.labelEn} onChange={(event) => setSlot({ ...slot, labelEn: event.target.value })} />
              <TextField label={t("deliverySettings.start")} type="time" value={slot.startTime} onChange={(event) => setSlot({ ...slot, startTime: event.target.value })} />
              <TextField label={t("deliverySettings.end")} type="time" value={slot.endTime} onChange={(event) => setSlot({ ...slot, endTime: event.target.value })} />
              <TextField
                label={t("deliverySettings.maxOrders")}
                hint={t("deliverySettings.maxOrdersHint")}
                type="number"
                min={1}
                value={slot.maxOrders}
                onChange={(event) => setSlot({ ...slot, maxOrders: event.target.value })}
              />
            </div>
            <fieldset>
              <legend className="text-sm font-medium">{t("deliverySettings.weekdays")}</legend>
              <div className="mt-2 flex flex-wrap gap-3 text-sm">
                {WEEKDAYS.map((day) => (
                  <label key={day} className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={slot.weekdays.includes(day)}
                      onChange={(event) =>
                        setSlot({ ...slot, weekdays: event.target.checked ? [...slot.weekdays, day] : slot.weekdays.filter((value) => value !== day) })
                      }
                    />
                    {weekdayName(day)}
                  </label>
                ))}
              </div>
            </fieldset>
            <Button disabled={action.pending} onClick={createSlot}>{t("deliverySettings.addSlot")}</Button>
          </div>
        )}
      </Card>

      <Card title={t("deliverySettings.blackoutTitle")} description={t("deliverySettings.blackoutHint")}>
        {data.blackouts.length === 0 ? (
          <p className="text-sm text-ocean-900/60">{t("deliverySettings.noBlackouts")}</p>
        ) : (
          <ul className="divide-y divide-ocean-900/10 text-sm">
            {data.blackouts.map((item) => (
              <li key={item.date} className="flex items-center justify-between gap-3 py-2">
                <span>
                  <span className="font-medium tabular-nums">{item.date}</span>
                  {(locale === "en" ? item.reasonEn : item.reasonEs) && <span className="text-ocean-900/60"> · {locale === "en" ? item.reasonEn : item.reasonEs}</span>}
                </span>
                {editable && (
                  <Button size="sm" variant="secondary" disabled={action.pending} onClick={() => action.run(() => deliverySettingsService.removeBlackout(item.date))}>
                    {t("deliverySettings.remove")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {editable && (
          <div className="mt-5 grid gap-4 border-t border-ocean-900/10 pt-5 sm:grid-cols-4">
            <TextField label={t("deliverySettings.date")} type="date" value={blackout.date} onChange={(event) => setBlackout({ ...blackout, date: event.target.value })} />
            <TextField label={t("deliverySettings.reasonEs")} value={blackout.reasonEs} onChange={(event) => setBlackout({ ...blackout, reasonEs: event.target.value })} />
            <TextField label={t("deliverySettings.reasonEn")} value={blackout.reasonEn} onChange={(event) => setBlackout({ ...blackout, reasonEn: event.target.value })} />
            <div className="flex items-end">
              <Button disabled={action.pending || !blackout.date} onClick={addBlackout}>{t("deliverySettings.addBlackout")}</Button>
            </div>
          </div>
        )}
      </Card>

      {data.providers && (
        <Card title={t("deliverySettings.paymentsTitle")} description={t("deliverySettings.paymentsHint")}>
          <ul className="grid gap-4 sm:grid-cols-2">
            {data.providers.map((provider) => (
              <li key={provider.code} className="space-y-3 rounded-xl border border-ocean-900/10 px-4 py-3 text-sm">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-semibold">{provider.name}</p>
                  <Badge tone={provider.isEnabled ? "success" : "neutral"}>
                    {provider.isEnabled ? t("deliverySettings.enabled") : t("deliverySettings.disabled")}
                  </Badge>
                </div>
                {provider.code === "mercadopago" && !data.gatewayConfigured && (
                  <p className="text-xs text-coral-600">{t("deliverySettings.gatewayMissing")}</p>
                )}
                {provider.code === "mercadopago" && editable && (
                  <SelectField
                    label={t("deliverySettings.environment")}
                    value={provider.environment ?? "sandbox"}
                    disabled={action.pending}
                    onChange={(event) => action.run(() => deliverySettingsService.setProvider(provider.code, provider.isEnabled, event.target.value))}
                  >
                    <option value="sandbox">{t("deliverySettings.sandbox")}</option>
                    <option value="production">{t("deliverySettings.production")}</option>
                  </SelectField>
                )}
                {editable && (
                  <Switch
                    label={t("deliverySettings.enableSwitch")}
                    checked={provider.isEnabled}
                    disabled={action.pending || (provider.code === "mercadopago" && !data.gatewayConfigured && !provider.isEnabled)}
                    onChange={(checked) => action.run(() => deliverySettingsService.setProvider(provider.code, checked, provider.environment))}
                  />
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
