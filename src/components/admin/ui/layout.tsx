import type { ReactNode } from "react";
import { Icon, type IconName } from "./icon";

/** Encabezado de página: título, descripción y acciones. */
export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  eyebrow?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && <div className="mb-2">{eyebrow}</div>}
        <h1 className="font-display text-2xl font-medium tracking-tight text-ocean-950 sm:text-3xl">{title}</h1>
        {description && <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-ocean-900/65">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

/** Contenedor con borde suave. `padded={false}` para tablas a sangre. */
export function Card({
  title,
  description,
  actions,
  children,
  padded = true,
  className = "",
}: {
  title?: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
  padded?: boolean;
  className?: string;
}) {
  return (
    <section className={`rounded-2xl border border-ocean-900/10 bg-white shadow-[0_1px_2px_rgb(4_32_47/0.04)] ${className}`}>
      {(title || actions) && (
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-ocean-900/[0.07] px-5 py-4">
          <div>
            {title && <h2 className="text-sm font-semibold text-ocean-950">{title}</h2>}
            {description && <p className="mt-0.5 text-xs text-ocean-900/60">{description}</p>}
          </div>
          {actions}
        </header>
      )}
      <div className={padded ? "p-5" : ""}>{children}</div>
    </section>
  );
}

/** Indicador numérico del dashboard. */
export function StatCard({
  label,
  value,
  hint,
  icon,
}: {
  label: string;
  value: string;
  hint?: string;
  icon?: IconName;
}) {
  return (
    <div className="rounded-2xl border border-ocean-900/10 bg-white p-5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-ocean-900/65">{label}</p>
        {icon && (
          <span className="grid size-9 place-items-center rounded-xl bg-lagoon-100 text-lagoon-600">
            <Icon name={icon} className="size-[18px]" />
          </span>
        )}
      </div>
      <p className="mt-3 font-display text-2xl font-medium tracking-tight text-ocean-950 tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-xs text-ocean-900/55">{hint}</p>}
    </div>
  );
}

/** Mensaje cuando una lista no tiene elementos. */
export function EmptyState({
  icon = "info",
  title,
  text,
  action,
}: {
  icon?: IconName;
  title: string;
  text?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      <span className="grid size-12 place-items-center rounded-2xl bg-shell-100 text-ocean-900/60">
        <Icon name={icon} className="size-6" />
      </span>
      <p className="mt-4 font-semibold text-ocean-950">{title}</p>
      {text && <p className="mt-1 max-w-sm text-sm text-ocean-900/60">{text}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

/** Aviso en línea (información, advertencia). */
export function Notice({
  tone = "info",
  children,
}: {
  tone?: "info" | "warning";
  children: ReactNode;
}) {
  const styles =
    tone === "warning"
      ? "border-mango-400/40 bg-mango-100/70 text-mango-700"
      : "border-lagoon-500/25 bg-lagoon-100/60 text-ocean-900";
  return (
    <div className={`flex gap-3 rounded-xl border px-4 py-3 text-sm leading-relaxed ${styles}`}>
      <Icon name={tone === "warning" ? "alert" : "info"} className="mt-0.5 size-[18px]" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
