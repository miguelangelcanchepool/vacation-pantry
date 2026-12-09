"use client";

import { useState } from "react";
import { useAdminCan, useAdminRole } from "@/components/admin/runtime";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/admin/ui/button";
import { Drawer } from "@/components/admin/ui/drawer";
import { FilterSelect, SelectField, TextareaField, TextField } from "@/components/admin/ui/form";
import { Card, EmptyState, Notice } from "@/components/admin/ui/layout";
import { Link } from "@/i18n/navigation";
import { formatDateTime, formatDay, formatTimeRange } from "@/lib/admin/format";
import { addDays, cancunDate, deliveryDateRange, manualTransitions } from "@/lib/business-rules";
import {
  deliveriesService,
  isSupabaseMode,
  ordersService,
  useServiceAction,
  useServiceQuery,
  type DeliveryRow,
} from "@/services/admin";
import { FilterBar, Loading, ModuleFrame, OrderStatusBadge, Pending, RuleError, useLocalized, ZoneLabel } from "./shared";

type Panel = { kind: "assign" | "reschedule"; row: DeliveryRow } | null;

export function DeliveriesView() {
  const t = useTranslations("Admin");
  const locale = useLocale();
  const text = useLocalized();
  const role = useAdminRole();
  const adminCan = useAdminCan();
  const { data } = useServiceQuery(() => deliveriesService.listDeliveries());
  const action = useServiceAction();
  const [range, setRange] = useState("upcoming");
  const [zone, setZone] = useState("all");
  const [panel, setPanel] = useState<Panel>(null);

  const today = data ? cancunDate(data.now) : "";
  const rows = (data?.rows ?? []).filter((row) => {
    const date = row.order.deliveryDate;
    const inRange =
      range === "all" ||
      (range === "today" && date === today) ||
      (range === "tomorrow" && date === addDays(today, 1)) ||
      (range === "upcoming" && date >= today && row.order.status !== "delivered");
    return inRange && (zone === "all" || row.zone === zone);
  });
  const groups = rows.reduce<Record<string, DeliveryRow[]>>((acc, row) => {
    (acc[row.order.deliveryDate] ??= []).push(row);
    return acc;
  }, {});

  return (
    <ModuleFrame module="deliveries">
      <RuleError error={panel ? null : action.error} />
      <Card padded={false}>
        <FilterBar>
          <FilterSelect label={t("deliveries.range")} value={range} onChange={(event) => setRange(event.target.value)} className="sm:w-56">
            {(["upcoming", "today", "tomorrow", "all"] as const).map((value) => (
              <option key={value} value={value}>{t(`deliveries.ranges.${value}`)}</option>
            ))}
          </FilterSelect>
          <FilterSelect label={t("ui.zoneFilter")} value={zone} onChange={(event) => setZone(event.target.value)} className="sm:w-44">
            <option value="all">{`${t("ui.zoneFilter")}: ${t("common.all")}`}</option>
            <option value="cancun">{t("ui.zones.cancun")}</option>
            <option value="isla_mujeres">{t("ui.zones.isla_mujeres")}</option>
          </FilterSelect>
        </FilterBar>
        {!data ? (
          <Loading />
        ) : rows.length === 0 ? (
          <EmptyState icon="deliveries" title={t("deliveries.empty")} text={t("common.noResultsText")} />
        ) : (
          <div className="divide-y divide-ocean-900/[0.07]">
            {Object.entries(groups).map(([date, items]) => (
              <section key={date} aria-label={formatDay(date, locale, true)}>
                <h2 className="bg-shell-50/80 px-5 py-2 text-xs font-semibold uppercase tracking-[0.1em] text-ocean-900/60">
                  {formatDay(date, locale, true)}
                  {date === today && ` · ${t("deliveries.ranges.today")}`}
                </h2>
                <ul className="divide-y divide-ocean-900/[0.07]">
                  {items.map((row) => {
                    const transitions = manualTransitions(row.order.status, role).filter((item) => item.to !== "cancelled");
                    const editable = !["delivered", "out_for_delivery"].includes(row.order.status);
                    return (
                      <li key={row.order.id} className="grid gap-3 px-5 py-4 lg:grid-cols-[8rem_1fr_auto] lg:items-center">
                        <div className="text-sm">
                          <p className="font-semibold text-ocean-950">{formatTimeRange(row.order.deliveryWindowStart, row.order.deliveryWindowEnd, locale)}</p>
                          <p className="text-xs text-ocean-900/60">{text(row.order.deliverySlotLabel)}</p>
                        </div>
                        <div className="min-w-0 text-sm">
                          <div className="flex flex-wrap items-center gap-2">
                            <Link href={`/admin/orders/${row.order.orderNumber}`} className="font-semibold text-ocean-950 hover:text-lagoon-600 hover:underline">
                              {row.order.orderNumber}
                            </Link>
                            <OrderStatusBadge status={row.order.status} />
                          </div>
                          <p className="mt-0.5 text-ocean-900/75">
                            {row.order.propertyName} · <ZoneLabel zone={row.zone} /> · {row.order.customerName}
                          </p>
                          <p className="text-xs text-ocean-900/60">
                            {t("deliveries.assignee")}: {row.assigneeName ?? <Pending>{t("deliveries.unassigned")}</Pending>}
                            {row.delivery.assignee?.kind === "external" && ` · ${t("deliveries.external")}`}
                            {row.delivery.dispatchedAt && ` · ${t("deliveries.dispatched", { time: formatDateTime(row.delivery.dispatchedAt, locale) })}`}
                            {row.delivery.deliveredAt && ` · ${t("deliveries.delivered", { time: formatDateTime(row.delivery.deliveredAt, locale) })}`}
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2 lg:justify-end">
                          {editable && adminCan("orders.deliver") && (
                            <Button size="sm" variant="secondary" onClick={() => { action.clearError(); setPanel({ kind: "assign", row }); }}>
                              {t("deliveries.assign")}
                            </Button>
                          )}
                          {/* V2 no define reprogramación: solo en la demostración. */}
                          {editable && !isSupabaseMode() && adminCan("orders.operate") && (
                            <Button size="sm" variant="secondary" icon="calendar" onClick={() => { action.clearError(); setPanel({ kind: "reschedule", row }); }}>
                              {t("deliveries.reschedule")}
                            </Button>
                          )}
                          {transitions
                            .filter((item) => !item.reasonRequired && (item.to === "out_for_delivery" || item.to === "delivered"))
                            .map((item) => (
                              <Button key={item.to} size="sm" onClick={() => action.run(() => ordersService.transitionOrder(row.order.id, item.to))} disabled={action.pending}>
                                {t(`orders.transitions.${item.to}`)}
                              </Button>
                            ))}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}
      </Card>

      {panel?.kind === "assign" && <AssignDrawer row={panel.row} onClose={() => setPanel(null)} />}
      {panel?.kind === "reschedule" && <RescheduleDrawer row={panel.row} now={data!.now} onClose={() => setPanel(null)} />}
    </ModuleFrame>
  );
}

/** DEMO: responsable = administrador o repartidor externo (nombre libre). */
function AssignDrawer({ row, onClose }: { row: DeliveryRow; onClose: () => void }) {
  const t = useTranslations("Admin");
  const { data: users } = useServiceQuery(() => deliveriesService.listAssignableUsers());
  const action = useServiceAction();
  const current = row.delivery.assignee;
  const [kind, setKind] = useState<"admin" | "external" | "none">(current?.kind ?? "none");
  const [userId, setUserId] = useState(current?.kind === "admin" ? current.userId : "");
  const [name, setName] = useState(current?.kind === "external" ? current.name : "");

  const submit = async () => {
    const assignee = kind === "none" ? null : kind === "admin" ? { kind, userId } : { kind, name };
    const result = await action.run(() => deliveriesService.assignDelivery(row.order.id, assignee));
    if (result.ok) onClose();
  };

  return (
    <Drawer open onClose={onClose} title={t("deliveries.assignTitle", { order: row.order.orderNumber })} closeLabel={t("common.close")}
      footer={<div className="flex gap-2"><Button onClick={submit} disabled={action.pending}>{t("common.save")}</Button><Button variant="secondary" onClick={onClose}>{t("common.cancel")}</Button></div>}>
      <div className="space-y-5">
        {!isSupabaseMode() && <Notice tone="warning">{t("deliveries.assigneeDemo")}</Notice>}
        <SelectField label={t("deliveries.assigneeType")} value={kind} onChange={(event) => setKind(event.target.value as typeof kind)}>
          <option value="none">{t("deliveries.unassigned")}</option>
          <option value="admin">{t("deliveries.typeAdmin")}</option>
          {/* V2: el responsable es un administrador (sin repartidores externos). */}
          {!isSupabaseMode() && <option value="external">{t("deliveries.typeExternal")}</option>}
        </SelectField>
        {kind === "admin" && (
          <SelectField label={t("deliveries.adminUser")} value={userId} onChange={(event) => setUserId(event.target.value)}>
            <option value="">—</option>
            {(users ?? []).map((user) => <option key={user.id} value={user.id}>{user.fullName}</option>)}
          </SelectField>
        )}
        {kind === "external" && (
          <TextField label={t("deliveries.externalName")} hint={t("deliveries.externalHint")} value={name} onChange={(event) => setName(event.target.value)} />
        )}
        <RuleError error={action.error} />
      </div>
    </Drawer>
  );
}

/** Reprogramación con las mismas reglas que al crear el pedido. */
function RescheduleDrawer({ row, now, onClose }: { row: DeliveryRow; now: string; onClose: () => void }) {
  const t = useTranslations("Admin");
  const locale = useLocale();
  const text = useLocalized();
  const adminCan = useAdminCan();
  const { data: slots } = useServiceQuery(() => deliveriesService.listDeliverySlots());
  const action = useServiceAction();
  const [date, setDate] = useState(row.order.deliveryDate);
  const [slotId, setSlotId] = useState(row.order.deliverySlotId);
  const [override, setOverride] = useState("");
  const range = deliveryDateRange(row.order.arrivalDate, row.order.departureDate);

  const submit = async () => {
    const result = await action.run(() => deliveriesService.rescheduleDelivery({ orderId: row.order.id, date, slotId, overrideReason: override }));
    if (result.ok) onClose();
  };

  return (
    <Drawer open onClose={onClose} title={t("deliveries.rescheduleTitle", { order: row.order.orderNumber })} closeLabel={t("common.close")}
      footer={<div className="flex gap-2"><Button onClick={submit} disabled={action.pending}>{t("common.save")}</Button><Button variant="secondary" onClick={onClose}>{t("common.cancel")}</Button></div>}>
      <div className="space-y-5">
        <Notice>
          {t("deliveries.rulesNote", {
            from: formatDay(range.from, locale),
            to: formatDay(range.to, locale),
            now: formatDateTime(now, locale),
          })}
        </Notice>
        <TextField label={t("deliveries.date")} type="date" min={range.from} max={range.to} value={date} onChange={(event) => setDate(event.target.value)} />
        <SelectField label={t("deliveries.slot")} value={slotId} onChange={(event) => setSlotId(event.target.value)} hint={t("deliveries.slotsDemo")}>
          {(slots ?? []).map((slot) => (
            <option key={slot.id} value={slot.id}>{text(slot.label)} · {slot.startTime}–{slot.endTime}</option>
          ))}
        </SelectField>
        {adminCan("orders.override_lead_time") && (
          <TextareaField label={t("deliveries.override")} hint={t("deliveries.overrideHint")} requirementLabel={t("common.optional")} value={override} onChange={(event) => setOverride(event.target.value)} rows={2} />
        )}
        <RuleError error={action.error} />
      </div>
    </Drawer>
  );
}
