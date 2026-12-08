import type { ReactNode } from "react";

export type Column<Row> = {
  key: string;
  header: string;
  cell: (row: Row) => ReactNode;
  /** Alineación numérica a la derecha (importes). */
  align?: "left" | "right";
  /** Ocultar en pantallas pequeñas (la columna sigue disponible en el detalle). */
  hideBelow?: "sm" | "md" | "lg";
  className?: string;
};

const hide = { sm: "hidden sm:table-cell", md: "hidden md:table-cell", lg: "hidden lg:table-cell" };

/**
 * Tabla de datos accesible: encabezados reales (<th scope="col">), título
 * oculto para lectores de pantalla y desplazamiento horizontal en pantallas
 * estrechas. Sin dependencias.
 */
export function DataTable<Row>({
  caption,
  columns,
  rows,
  rowKey,
  empty,
}: {
  caption: string;
  columns: Column<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string;
  empty?: ReactNode;
}) {
  if (rows.length === 0 && empty) return <>{empty}</>;

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] border-collapse text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-ocean-900/10 bg-shell-50/80">
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                className={`whitespace-nowrap px-4 py-3 text-xs font-semibold uppercase tracking-[0.08em] text-ocean-900/55 first:pl-5 last:pr-5 ${
                  column.align === "right" ? "text-right" : "text-left"
                } ${column.hideBelow ? hide[column.hideBelow] : ""}`}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-ocean-900/[0.07]">
          {rows.map((row) => (
            <tr key={rowKey(row)} className="transition-colors hover:bg-shell-50">
              {columns.map((column) => (
                <td
                  key={column.key}
                  className={`whitespace-nowrap px-4 py-3.5 align-middle text-ocean-950 first:pl-5 last:pr-5 ${
                    column.align === "right" ? "text-right tabular-nums" : ""
                  } ${column.hideBelow ? hide[column.hideBelow] : ""} ${column.className ?? ""}`}
                >
                  {column.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Pie de tabla con paginación sencilla. */
export function Pagination({
  label,
  previousLabel,
  nextLabel,
  page,
  totalPages,
  onPage,
}: {
  label: string;
  previousLabel: string;
  nextLabel: string;
  page: number;
  totalPages: number;
  onPage: (page: number) => void;
}) {
  const button =
    "h-9 rounded-xl border border-ocean-900/15 bg-white px-3 text-sm font-medium text-ocean-950 transition-colors hover:bg-shell-100 disabled:cursor-not-allowed disabled:opacity-40";
  return (
    <nav aria-label={label} className="flex items-center justify-between gap-3 border-t border-ocean-900/[0.07] px-5 py-3">
      <p className="text-xs text-ocean-900/60">{label}</p>
      <div className="flex gap-2">
        <button type="button" className={button} disabled={page <= 1} onClick={() => onPage(page - 1)}>
          {previousLabel}
        </button>
        <button type="button" className={button} disabled={page >= totalPages} onClick={() => onPage(page + 1)}>
          {nextLabel}
        </button>
      </div>
    </nav>
  );
}
