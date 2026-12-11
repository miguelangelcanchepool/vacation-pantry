"use client";

import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { Badge } from "@/components/admin/ui/badge";
import { Button } from "@/components/admin/ui/button";
import { DataTable, type Column } from "@/components/admin/ui/data-table";
import { TextField } from "@/components/admin/ui/form";
import { Card, EmptyState, Notice, StatCard } from "@/components/admin/ui/layout";
import { useAdminCan } from "@/components/admin/runtime";
import { toCsv, toXlsx, type Sheet } from "@/lib/reports/export";
import { PERIOD_PRESETS, presetPeriod, validatePeriod, type Period, type PeriodPreset } from "@/lib/reports/periods";
import { sortProducts, type ProductSales, type ProductSort, type SalesReport } from "@/lib/reports/sales";
import { reportsService, useServiceQuery } from "@/services/admin";
import { Loading, ModuleFrame, RuleError, useMoney } from "./shared";

/**
 * Reportes de ventas y utilidad bruta.
 * - reports.read: ventas, pedidos, gráfica y productos.
 * - reports.profitability + costs.read: costo histórico y utilidad (el servidor
 *   no envía costos sin ambos permisos).
 * - reports.export: descarga en CSV y Excel del periodo consultado.
 */
export function ReportsView() {
  const t = useTranslations("Admin.reports");
  const can = useAdminCan();
  const today = useMemo(() => reportsService.reportToday(), []);
  const [preset, setPreset] = useState<PeriodPreset>("last7");
  const [custom, setCustom] = useState<Period>(() => presetPeriod("last7", today));
  const [applied, setApplied] = useState<Period>(() => presetPeriod("last7", today));
  const customError = preset === "custom" ? validatePeriod(custom) : null;

  const choose = (value: PeriodPreset) => {
    setPreset(value);
    if (value !== "custom") setApplied(presetPeriod(value, today));
  };

  // Sin reports.read no se consulta (el servidor también lo rechaza).
  const allowed = can("reports.read");
  const { data, error } = useServiceQuery(
    () => (allowed ? reportsService.getSalesReport(applied) : Promise.resolve(undefined)),
    `${allowed}|${applied.from}|${applied.to}`,
  );
  const report = data && data.period.from === applied.from && data.period.to === applied.to ? data : undefined;

  return (
    <ModuleFrame
      module="reports"
      actions={can("reports.export") && report ? <ExportButtons report={report} /> : undefined}
    >
      <Card>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div role="group" aria-label={t("period.label")} className="flex flex-wrap gap-2">
            {PERIOD_PRESETS.map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={preset === value}
                onClick={() => choose(value)}
                className={`rounded-full border px-3.5 py-1.5 text-sm font-medium transition ${
                  preset === value ? "border-ocean-950 bg-ocean-950 text-white" : "border-ocean-900/15 bg-white text-ocean-900 hover:border-ocean-900/40"
                }`}
              >
                {t(`period.${value}`)}
              </button>
            ))}
          </div>
          {preset === "custom" && (
            <form
              className="flex flex-wrap items-end gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                if (!customError) setApplied(custom);
              }}
            >
              <TextField type="date" label={t("period.from")} value={custom.from} max={today} onChange={(event) => setCustom({ ...custom, from: event.target.value })} className="w-40" />
              <TextField type="date" label={t("period.to")} value={custom.to} max={today} onChange={(event) => setCustom({ ...custom, to: event.target.value })} className="w-40" />
              <Button type="submit" variant="secondary" disabled={Boolean(customError)}>{t("period.apply")}</Button>
            </form>
          )}
        </div>
        {customError && <p role="alert" className="mt-3 text-sm text-coral-600">{t(`period.errors.${customError}`)}</p>}
        <p className="mt-3 text-xs text-ocean-900/60">
          {t("period.range", { from: applied.from, to: applied.to })} · {t("period.basis")}
        </p>
      </Card>

      <RuleError error={error} />
      {error ? null : !report ? <Loading /> : <ReportBody report={report} />}
    </ModuleFrame>
  );
}

function ReportBody({ report }: { report: SalesReport }) {
  const t = useTranslations("Admin.reports");
  const money = useMoney();
  const { summary, profitability } = report;

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label={t("kpi.collected")} value={money(summary.collectedCents)} hint={t("kpi.collectedHint")} icon="payments" />
        <StatCard
          label={t("kpi.orders")}
          value={String(summary.orders)}
          hint={summary.otherOrders > 0 ? t("kpi.other", { count: summary.otherOrders }) : t("kpi.ordersHint")}
          icon="orders"
        />
        <StatCard label={t("kpi.paid")} value={String(summary.paidOrders)} hint={t("kpi.paidHint")} icon="check" />
        <StatCard label={t("kpi.pending")} value={String(summary.pendingOrders)} hint={t("kpi.pendingHint", { amount: money(summary.pendingAmountCents) })} icon="clock" />
        <StatCard label={t("kpi.cancelled")} value={String(summary.cancelledOrders)} hint={t("kpi.cancelledHint")} icon="close" />
        {profitability && (
          <>
            <StatCard
              label={t("kpi.cost")}
              value={money(profitability.costCents)}
              hint={profitability.complete ? t("kpi.costComplete") : t("kpi.costIncomplete", { count: profitability.pendingLines })}
              icon="layers"
            />
            <StatCard
              label={profitability.complete ? t("kpi.profit") : t("kpi.profitIncomplete")}
              value={profitability.costedSalesCents > 0 ? money(profitability.profitCents) : "—"}
              hint={profitability.marginPct === null ? t("kpi.noMargin") : t("kpi.margin", { pct: formatPct(profitability.marginPct) })}
              icon="reports"
            />
          </>
        )}
      </div>

      <SalesChart report={report} />
      {profitability ? <ProfitSummary report={report} /> : <Notice>{t("profit.noAccess")}</Notice>}
      <TopProducts report={report} />
    </>
  );
}

function formatPct(value: number) {
  return `${value.toFixed(1)} %`;
}

/** Barras de ventas cobradas por día (SVG propio, sin dependencias). */
function SalesChart({ report }: { report: SalesReport }) {
  const t = useTranslations("Admin.reports");
  const money = useMoney();
  const locale = useLocale();
  const days = report.daily;
  const max = Math.max(0, ...days.map((day) => day.collectedCents));
  const width = 720;
  const height = 200;
  const pad = { top: 12, bottom: 28, left: 8, right: 8 };
  const slot = (width - pad.left - pad.right) / Math.max(days.length, 1);
  const bar = Math.max(2, Math.min(36, slot * 0.7));
  const labelEvery = Math.ceil(days.length / 10);
  const dayLabel = (date: string) =>
    new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

  return (
    <Card title={t("chart.title")} description={max > 0 ? t("chart.max", { amount: money(max) }) : undefined}>
      {max === 0 ? (
        <EmptyState icon="reports" title={t("chart.empty")} />
      ) : (
        <>
          <svg viewBox={`0 0 ${width} ${height}`} className="h-52 w-full" role="img" aria-label={t("chart.title")}>
            <line x1={pad.left} x2={width - pad.right} y1={height - pad.bottom} y2={height - pad.bottom} className="stroke-ocean-900/15" />
            {days.map((day, index) => {
              const h = max ? ((height - pad.top - pad.bottom) * day.collectedCents) / max : 0;
              const x = pad.left + slot * index + (slot - bar) / 2;
              return (
                <g key={day.date}>
                  <rect x={x} y={height - pad.bottom - h} width={bar} height={Math.max(h, day.collectedCents > 0 ? 1 : 0)} rx={Math.min(4, bar / 3)} className="fill-lagoon-500">
                    <title>{`${dayLabel(day.date)}: ${money(day.collectedCents)} · ${t("chart.paidOrders", { count: day.paidOrders })}`}</title>
                  </rect>
                  {index % labelEvery === 0 && (
                    <text x={x + bar / 2} y={height - 8} textAnchor="middle" className="fill-ocean-900/55 text-[11px]">
                      {dayLabel(day.date)}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
          <table className="sr-only">
            <caption>{t("chart.title")}</caption>
            <tbody>
              {days.map((day) => (
                <tr key={day.date}>
                  <th scope="row">{day.date}</th>
                  <td>{money(day.collectedCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </Card>
  );
}

function ProfitSummary({ report }: { report: SalesReport }) {
  const t = useTranslations("Admin.reports");
  const money = useMoney();
  const p = report.profitability!;
  if (p.lines === 0) {
    return (
      <Card title={t("profit.title")}>
        <EmptyState icon="reports" title={t("profit.noLines")} />
      </Card>
    );
  }
  const rows: Array<[string, string, boolean?]> = [
    [t("profit.sales"), money(p.salesCents)],
    [t("profit.costedSales"), money(p.costedSalesCents)],
    [t("profit.cost"), money(p.costCents)],
    [p.complete ? t("profit.profit") : t("profit.profitIncomplete"), p.costedSalesCents > 0 ? money(p.profitCents) : "—", true],
    [t("profit.margin"), p.marginPct === null ? "—" : formatPct(p.marginPct), true],
  ];
  if (!p.complete) rows.splice(2, 0, [t("profit.pendingSales"), money(p.pendingSalesCents)]);

  return (
    <Card
      title={t("profit.title")}
      actions={<Badge tone={p.complete ? "success" : "warning"}>{p.complete ? t("profit.badgeComplete") : t("profit.badgeIncomplete")}</Badge>}
    >
      <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map(([label, value, strong]) => (
          <div key={label} className="flex items-baseline justify-between gap-3 border-b border-ocean-900/[0.07] pb-2">
            <dt className="text-sm text-ocean-900/65">{label}</dt>
            <dd className={`tabular-nums ${strong ? "font-semibold text-ocean-950" : "text-ocean-900"}`}>{value}</dd>
          </div>
        ))}
      </dl>
      <p className={`mt-4 text-sm ${p.complete ? "text-ocean-900/70" : "text-coral-600"}`}>
        {p.complete ? t("profit.complete") : t("profit.incomplete", { count: p.pendingLines, amount: money(p.pendingSalesCents) })}
      </p>
      <p className="mt-2 text-xs text-ocean-900/55">{t("profit.formula")}</p>
    </Card>
  );
}

function TopProducts({ report }: { report: SalesReport }) {
  const t = useTranslations("Admin.reports");
  const money = useMoney();
  const locale = useLocale();
  const [sort, setSort] = useState<ProductSort>("quantity");
  const rows = sortProducts(report.products, sort);
  const withCosts = report.profitability !== null;

  const columns: Column<ProductSales>[] = [
    {
      key: "product",
      header: t("products.colProduct"),
      cell: (row) => (
        <div>
          <p className="font-semibold text-ocean-950">{locale === "en" ? row.nameEn : row.nameEs}</p>
          {row.sku && <p className="text-xs text-ocean-900/55">{row.sku}</p>}
        </div>
      ),
    },
    { key: "category", header: t("products.colCategory"), hideBelow: "md", cell: (row) => row.categoryEs },
    { key: "quantity", header: t("products.colQuantity"), align: "right", cell: (row) => <span className="tabular-nums">{row.quantity}</span> },
    { key: "sales", header: t("products.colSales"), align: "right", cell: (row) => <span className="font-semibold tabular-nums text-ocean-950">{money(row.salesCents)}</span> },
    ...(withCosts
      ? ([
          {
            key: "cost",
            header: t("products.colCost"),
            align: "right",
            cell: (row) =>
              row.costCents === null ? (
                <Badge tone="warning">{t("products.costPending")}</Badge>
              ) : (
                <div>
                  <span className="tabular-nums text-ocean-900/75">{money(row.costCents)}</span>
                  {row.pendingCostLines! > 0 && <p className="text-xs text-coral-600">{t("products.partial", { count: row.pendingCostLines! })}</p>}
                </div>
              ),
          },
          {
            key: "profit",
            header: t("products.colProfit"),
            align: "right",
            cell: (row) => (row.profitCents === null ? <span className="text-ocean-900/40">—</span> : <span className="font-semibold tabular-nums text-ocean-950">{money(row.profitCents)}</span>),
          },
        ] satisfies Column<ProductSales>[])
      : []),
  ];

  return (
    <Card
      padded={false}
      title={t("products.title")}
      description={t("products.hint")}
      actions={
        <div role="group" aria-label={t("products.sortBy")} className="flex gap-1 rounded-full bg-ocean-900/[0.05] p-1">
          {(["quantity", "sales"] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={sort === value}
              onClick={() => setSort(value)}
              className={`rounded-full px-3 py-1 text-xs font-semibold ${sort === value ? "bg-white text-ocean-950 shadow-sm" : "text-ocean-900/65 hover:text-ocean-950"}`}
            >
              {t(value === "quantity" ? "products.byQuantity" : "products.bySales")}
            </button>
          ))}
        </div>
      }
    >
      <DataTable caption={t("products.title")} columns={columns} rows={rows} rowKey={(row) => row.key}
        empty={<EmptyState icon="products" title={t("products.empty")} />} />
    </Card>
  );
}

/** Descargas del periodo consultado. Solo incluyen lo que el servidor envió (sin costos si no hay permiso). */
function ExportButtons({ report }: { report: SalesReport }) {
  const t = useTranslations("Admin.reports");
  const sheets = useReportSheets(report);
  const base = `vacation-pantry-reporte-${report.period.from}_${report.period.to}`;
  const download = (content: BlobPart, type: string, name: string) => {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="secondary" onClick={() => download(toCsv(sheets), "text/csv;charset=utf-8", `${base}.csv`)}>{t("export.csv")}</Button>
      <Button variant="secondary" onClick={() => download(toXlsx(sheets) as BlobPart, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", `${base}.xlsx`)}>
        {t("export.xlsx")}
      </Button>
    </div>
  );
}

const pesos = (cents: number | null) => (cents === null ? null : cents / 100);

function useReportSheets(report: SalesReport): Sheet[] {
  const t = useTranslations("Admin.reports");
  const locale = useLocale();
  const { summary, profitability: p } = report;
  const mxn = (label: string) => `${label} (MXN)`;

  const summaryRows: Sheet["rows"] = [
    [t("export.metric"), t("export.value")],
    [t("export.period"), `${report.period.from} – ${report.period.to}`],
    [t("kpi.orders"), summary.orders],
    [t("kpi.paid"), summary.paidOrders],
    [t("kpi.pending"), summary.pendingOrders],
    [t("kpi.cancelled"), summary.cancelledOrders],
    [t("export.otherOrders"), summary.otherOrders],
    [mxn(t("kpi.collected")), pesos(summary.collectedCents)],
    [mxn(t("export.pendingAmount")), pesos(summary.pendingAmountCents)],
  ];
  if (p) {
    summaryRows.push(
      [mxn(t("profit.sales")), pesos(p.salesCents)],
      [mxn(t("profit.costedSales")), pesos(p.costedSalesCents)],
      [mxn(t("profit.pendingSales")), pesos(p.pendingSalesCents)],
      [mxn(t("profit.cost")), pesos(p.costCents)],
      [mxn(p.complete ? t("profit.profit") : t("profit.profitIncomplete")), pesos(p.profitCents)],
      [`${t("profit.margin")} (%)`, p.marginPct],
      [t("export.pendingLines"), p.pendingLines],
      [t("export.status"), p.complete ? t("profit.badgeComplete") : t("profit.badgeIncomplete")],
    );
  }

  const productHeader = [t("products.colProduct"), t("products.colCategory"), "SKU", t("products.colQuantity"), mxn(t("products.colSales"))];
  if (p) productHeader.push(mxn(t("products.colCost")), mxn(t("products.colProfit")), `${t("profit.margin")} (%)`, t("export.pendingLines"));

  return [
    { name: t("export.sheets.summary"), rows: summaryRows },
    {
      name: t("export.sheets.daily"),
      rows: [[t("export.date"), mxn(t("kpi.collected")), t("kpi.paid"), t("kpi.pending")], ...report.daily.map((day) => [day.date, pesos(day.collectedCents), day.paidOrders, day.pendingOrders])],
    },
    {
      name: t("export.sheets.products"),
      rows: [
        productHeader,
        ...sortProducts(report.products, "quantity").map((row) => {
          const base: Sheet["rows"][number] = [locale === "en" ? row.nameEn : row.nameEs, row.categoryEs, row.sku ?? "", row.quantity, pesos(row.salesCents)];
          if (p) {
            const margin = row.profitCents === null || !row.costedSalesCents ? null : Math.round((row.profitCents / row.costedSalesCents) * 1000) / 10;
            base.push(pesos(row.costCents), pesos(row.profitCents), margin, row.pendingCostLines);
          }
          return base;
        }),
      ],
    },
  ];
}
