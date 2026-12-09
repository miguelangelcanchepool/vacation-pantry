"use client";

/**
 * Piezas compartidas por los módulos del portal: marco de página (título,
 * permiso), estados, mensajes de reglas y formatos.
 */
import type { ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { navItemsByKey, type NavKey } from "@/components/admin/shell/nav-config";
import { useAdminRuntime } from "@/components/admin/runtime";
import { PermissionGate } from "@/components/admin/shell/permission-gate";
import { Badge } from "@/components/admin/ui/badge";
import { Icon } from "@/components/admin/ui/icon";
import { Notice, PageHeader } from "@/components/admin/ui/layout";
import { formatCents, formatDateTime } from "@/lib/admin/format";
import { ORDER_STATUS_TONE, PAYMENT_STATUS_TONE, type OrderStatus, type PaymentStatus } from "@/lib/admin/statuses";
import type { ActionError, Localized, Zone } from "@/services/admin";
import { DEMO_NOW } from "@/services/admin/_demo/seed";

/** Marco de un módulo: encabezado, aviso de origen de datos y control de permiso. */
export function ModuleFrame({
  module,
  actions,
  notice,
  children,
}: {
  module: NavKey;
  actions?: ReactNode;
  notice?: ReactNode;
  children: ReactNode;
}) {
  const t = useTranslations("Admin");
  const isDemo = useAdminRuntime().mode === "demo";
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={isDemo ? <DemoClock /> : <LiveDataBadge />}
        title={t(`modules.${module}.title`)}
        description={t(`modules.${module}.description`)}
        actions={actions}
      />
      {notice}
      <PermissionGate permission={navItemsByKey[module].permission}>
        <div className="space-y-6">{children}</div>
      </PermissionGate>
    </div>
  );
}

/** Modo Supabase: los datos vienen de la base real (con RLS). */
export function LiveDataBadge() {
  const t = useTranslations("Admin");
  return <Badge tone="success">{t("ui.liveData")}</Badge>;
}

/** Etiqueta "Demostración · reloj fijo": los plazos se calculan con esta hora. */
export function DemoClock() {
  const t = useTranslations("Admin");
  const locale = useLocale();
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Badge tone="warning">{t("demo.badge")}</Badge>
      <span className="inline-flex items-center gap-1 text-xs text-ocean-900/55">
        <Icon name="clock" className="size-3.5" />
        {t("ui.demoClock", { time: formatDateTime(DEMO_NOW, locale) })}
      </span>
    </span>
  );
}

export function Loading() {
  const t = useTranslations("Admin.ui");
  return (
    <div role="status" className="px-5 py-12 text-center text-sm text-ocean-900/55">
      {t("loading")}
    </div>
  );
}

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  const t = useTranslations("Admin.status.order");
  return <Badge tone={ORDER_STATUS_TONE[status]}>{t(status)}</Badge>;
}

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  const t = useTranslations("Admin.status.payment");
  return <Badge tone={PAYMENT_STATUS_TONE[status]}>{t(status)}</Badge>;
}

export function ZoneLabel({ zone }: { zone: Zone | null }) {
  const t = useTranslations("Admin.ui.zones");
  return <>{t(zone ?? "unknown")}</>;
}

/** Texto bilingüe (columnas *_es / *_en) en el idioma de la pantalla. */
export function useLocalized() {
  const locale = useLocale();
  return (value: Localized | null | undefined) => (value ? (locale === "en" ? value.en : value.es) : "");
}

export function useMoney() {
  const locale = useLocale();
  return (cents: number | null | undefined) => (cents === null || cents === undefined ? "—" : formatCents(cents, locale));
}

const MONEY_PARAMS = new Set(["min", "max"]);

/** Mensaje de una regla incumplida (`Admin.rules.<code>`). */
export function useRuleMessage() {
  const t = useTranslations("Admin.rules");
  const money = useMoney();
  return (error: ActionError) => {
    const params: Record<string, string | number> = {};
    for (const [key, value] of Object.entries(error.params ?? {})) {
      params[key] =
        MONEY_PARAMS.has(key) && typeof value === "number" && error.code !== "leadTimeTooShort" ? money(value) : value;
    }
    return t(error.code, params);
  };
}

export function RuleError({ error }: { error: ActionError | null }) {
  const message = useRuleMessage();
  if (!error) return null;
  return (
    <div role="alert" className="flex gap-2 rounded-xl border border-coral-600/25 bg-coral-100/70 px-3.5 py-2.5 text-sm text-coral-600">
      <Icon name="alert" className="mt-0.5 size-4 shrink-0" />
      <span>{message(error)}</span>
    </div>
  );
}

/** Aviso de que algo se simula (tareas programadas, notificaciones). */
export function SimulationNotice({ children }: { children: ReactNode }) {
  return <Notice tone="warning">{children}</Notice>;
}

/** Par etiqueta / valor para fichas de detalle. */
export function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium uppercase tracking-[0.08em] text-ocean-900/50">{label}</dt>
      <dd className="mt-1 break-words text-sm text-ocean-950">{children}</dd>
    </div>
  );
}

/** Toolbar de filtros sobre una tabla. */
export function FilterBar({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-3 border-b border-ocean-900/[0.07] px-5 py-4 sm:flex-row sm:flex-wrap">{children}</div>;
}

/** Recuadro gris para fotografías pendientes de Storage (no se usan fotos falsas). */
export function ImagePending({ label, className = "size-11" }: { label: string; className?: string }) {
  return (
    <span
      title={label}
      className={`grid shrink-0 place-items-center rounded-xl border border-dashed border-ocean-900/20 bg-shell-50 text-ocean-900/40 ${className}`}
    >
      <Icon name="image" className="size-4" />
      <span className="sr-only">{label}</span>
    </span>
  );
}

/** Texto de "pendiente de definir" con estilo consistente. */
export function Pending({ children }: { children: ReactNode }) {
  return <span className="text-sm italic text-mango-700">{children}</span>;
}
