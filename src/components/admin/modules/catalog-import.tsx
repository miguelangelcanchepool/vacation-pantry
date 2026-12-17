"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/admin/ui/badge";
import { Button } from "@/components/admin/ui/button";
import { Drawer } from "@/components/admin/ui/drawer";
import { Notice } from "@/components/admin/ui/layout";
import { catalogCsvTemplate, decodeCsvBytes, parseCsv, readCatalogRows, type CatalogImportRow, type CatalogRowError } from "@/lib/catalog/csv";
import { catalogService, type ActionError, type ImportSummary } from "@/services/admin";
import { RuleError } from "./shared";

/**
 * Carga del catálogo comercial desde CSV: 1) se lee y valida el archivo en
 * el navegador, 2) el servidor revisa categorías, perfiles fiscales y SKU
 * (vista previa, sin guardar) y 3) se aplica con la sesión del administrador.
 */
export function CatalogImport({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTranslations("Admin");
  const [fileName, setFileName] = useState<string | null>(null);
  const [rows, setRows] = useState<CatalogImportRow[]>([]);
  const [fileErrors, setFileErrors] = useState<CatalogRowError[]>([]);
  const [preview, setPreview] = useState<ImportSummary | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);

  const reset = () => {
    setRows([]);
    setFileErrors([]);
    setPreview(null);
    setError(null);
  };

  const readFile = async (file: File | undefined) => {
    reset();
    if (!file) return;
    setFileName(file.name);
    if (file.size > 2_000_000) {
      setFileErrors([{ line: 1, sku: null, code: "fileTooLarge" }]);
      return;
    }
    const parsed = readCatalogRows(parseCsv(decodeCsvBytes(await file.arrayBuffer())));
    setRows(parsed.rows);
    setFileErrors(parsed.errors);
    if (parsed.errors.length === 0 && parsed.rows.length > 0) await run(parsed.rows, false);
  };

  const run = async (list: CatalogImportRow[], apply: boolean) => {
    setPending(true);
    setError(null);
    try {
      const result = await catalogService.importCatalog(list, apply);
      if (result.ok) setPreview(result.data);
      else setError(result);
    } finally {
      setPending(false);
    }
  };

  const downloadTemplate = () => downloadCsv(catalogCsvTemplate(), "catalogo-vacation-pantry.csv");

  const serverErrors = preview?.results.filter((row) => row.action === "error") ?? [];
  const ready = preview && !preview.applied && serverErrors.length === 0 && fileErrors.length === 0;
  const counts = {
    create: preview?.results.filter((row) => row.action === "create").length ?? 0,
    update: preview?.results.filter((row) => row.action === "update").length ?? 0,
    unchanged: preview?.results.filter((row) => row.action === "unchanged").length ?? 0,
  };
  const describe = (code: string, column?: string) =>
    `${t.has(`catalogImport.errors.${code}`) ? t(`catalogImport.errors.${code}`) : code}${column ? ` (${column})` : ""}`;

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={t("catalogImport.title")}
      closeLabel={t("common.close")}
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>{t("common.close")}</Button>
          <Button disabled={!ready || pending} onClick={() => run(rows, true)}>
            {t("catalogImport.apply", { count: rows.length })}
          </Button>
        </div>
      }
    >
      <div className="space-y-5 text-sm">
        <p className="text-ocean-900/70">{t("catalogImport.intro")}</p>
        <ul className="list-disc space-y-1 pl-5 text-ocean-900/70">
          <li>{t("catalogImport.ruleUpdate")}</li>
          <li>{t("catalogImport.ruleProducts")}</li>
          <li>{t("catalogImport.rulePrices")}</li>
          <li>{t("catalogImport.ruleTax")}</li>
          <li>{t("catalogImport.rulePhotos")}</li>
        </ul>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" onClick={downloadTemplate}>{t("catalogImport.template")}</Button>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-ocean-900/15 px-4 py-2 font-medium hover:bg-ocean-900/[0.04]">
            <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(event) => readFile(event.target.files?.[0])} />
            {t("catalogImport.choose")}
          </label>
          {fileName && <span className="text-ocean-900/60">{fileName}</span>}
        </div>

        <RuleError error={error} />
        {pending && <p aria-live="polite">{t("catalogImport.checking")}</p>}

        {fileErrors.length > 0 && (
          <Notice tone="warning">
            <p className="font-semibold">{t("catalogImport.fileErrors", { count: fileErrors.length })}</p>
            <ul className="mt-2 space-y-1">
              {fileErrors.slice(0, 50).map((item, index) => (
                <li key={index}>{t("catalogImport.line", { line: item.line })}{item.sku ? ` · ${item.sku}` : ""}: {describe(item.code, item.column)}</li>
              ))}
            </ul>
          </Notice>
        )}

        {preview && (
          <div className="space-y-3">
            {preview.applied ? (
              <Notice>{t("catalogImport.done", { created: counts.create, updated: counts.update, unchanged: counts.unchanged, failed: serverErrors.length })}</Notice>
            ) : (
              <p>
                <Badge tone="success">{t("catalogImport.toCreate", { count: counts.create })}</Badge>{" "}
                <Badge tone="info">{t("catalogImport.toUpdate", { count: counts.update })}</Badge>{" "}
                <Badge tone="neutral">{t("catalogImport.unchanged", { count: counts.unchanged })}</Badge>{" "}
                {serverErrors.length > 0 && <Badge tone="danger">{t("catalogImport.withErrors", { count: serverErrors.length })}</Badge>}
              </p>
            )}
            {counts.create + counts.update > 0 && (
              <details className="rounded-xl border border-ocean-900/10 p-3">
                <summary className="cursor-pointer font-medium">{t("catalogImport.changedList")}</summary>
                <ul className="mt-2 max-h-60 space-y-1 overflow-y-auto text-ocean-900/70">
                  {preview.results
                    .filter((row) => row.action === "create" || row.action === "update")
                    .slice(0, 300)
                    .map((row) => (
                      <li key={row.line}>
                        {t("catalogImport.line", { line: row.line })} · {row.sku || "—"} · {t(row.action === "create" ? "catalogImport.actionCreate" : "catalogImport.actionUpdate")}
                      </li>
                    ))}
                </ul>
              </details>
            )}
            {serverErrors.length > 0 && (
              <ul className="space-y-1 rounded-xl border border-coral-500/30 bg-coral-100 p-3">
                {serverErrors.slice(0, 100).map((row) => (
                  <li key={row.line}>{t("catalogImport.line", { line: row.line })} · {row.sku}: {describe(row.code ?? "saveFailed")}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </Drawer>
  );
}

/** Descarga un CSV generado en el navegador (UTF-8; el contenido ya trae BOM si lo necesita). */
export function downloadCsv(content: string, fileName: string) {
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
