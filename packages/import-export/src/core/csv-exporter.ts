import { ImportExportError } from "../errors.js";
import type { ExportColumnDef, ExportOptions, ExportResult, ExportTemplate } from "../types.js";
import { DEFAULT_MAX_EXPORT_ROWS } from "./limits.js";

/**
 * Neutraliza inyección de fórmulas ("CSV/formula injection", ver OWASP
 * "CSV Injection"): si el texto empieza con un carácter que
 * Excel/LibreOffice/Google Sheets interpreta como inicio de fórmula
 * (`= + - @`, o un tab/CR que puede desplazar el parseo), se antepone una
 * comilla simple — la mitigación actualmente recomendada por OWASP (más
 * robusta que el prefijo de tab usado en versiones más viejas de esa
 * guía). Esto vuelve el contenido literal en cualquier hoja de cálculo que
 * lo abra, a costa de un carácter visible de más en ese caso (trade-off de
 * seguridad aceptado). Se aplica SIEMPRE, sin importar si la columna
 * "parece" de confianza — el paquete no tiene forma de saberlo desde acá.
 * Ver README §"Validaciones anti-inyección y anti-corrupción", punto 1.
 */
export function escapeFormulaPrefix(text: string): string {
  if (/^[=+\-@\t\r]/.test(text)) {
    return `'${text}`;
  }
  return text;
}

function quoteCsvField(raw: string, delimiter: string): string {
  const needsQuoting = raw.includes(delimiter) || raw.includes('"') || raw.includes("\n") || raw.includes("\r");
  const escaped = raw.replace(/"/g, '""');
  return needsQuoting ? `"${escaped}"` : escaped;
}

function formatDisplayValue(raw: unknown, format: ExportColumnDef<unknown>["format"]): string {
  if (raw === null || raw === undefined) return "";

  switch (format ?? "string") {
    case "number":
    case "integer":
      return typeof raw === "number" ? String(raw) : String(raw);
    case "boolean":
      return raw ? "true" : "false";
    case "date":
      return raw instanceof Date ? raw.toISOString().slice(0, 10) : String(raw);
    case "datetime":
      return raw instanceof Date ? raw.toISOString() : String(raw);
    case "string":
    default:
      return String(raw);
  }
}

/**
 * Genera el contenido CSV completo (encabezado + filas) como string, listo
 * para servir como descarga o subir a Storage. Aplica `escapeFormulaPrefix`
 * a TODAS las celdas (header incluido) y antepone BOM UTF-8 por defecto —
 * mismo criterio que `@modulos/reports-export` (se duplica la lógica en
 * vez de depender de ese paquete a propósito: `import-export` debe ser
 * standalone, ver README §"Decisiones y supuestos").
 *
 * No decide qué filas exportar ni aplica autorización propia: `rows` llega
 * ya filtrado/autorizado por quien llama (ver `types.ts`, comentario de
 * cabecera).
 */
export function exportToCsv<TRow>(
  template: ExportTemplate<TRow>,
  rows: readonly TRow[],
  options: ExportOptions = {}
): ExportResult {
  const allColumns = template.columns;
  const selectedKeys = options.columns ?? allColumns.map((c) => c.key);

  const columns: ExportColumnDef<TRow>[] = selectedKeys.map((key) => {
    const found = allColumns.find((c) => c.key === key);
    if (!found) {
      throw new ImportExportError("UNKNOWN_EXPORT_COLUMN", `La columna "${key}" no existe en la plantilla "${template.id}".`);
    }
    return found;
  });

  if (columns.length === 0) {
    throw new ImportExportError("EMPTY_COLUMNS", "El export debe incluir al menos una columna.");
  }

  const maxRows = options.maxRows ?? DEFAULT_MAX_EXPORT_ROWS;
  if (rows.length > maxRows) {
    throw new ImportExportError("TOO_MANY_ROWS", `El export excede el máximo de ${maxRows} filas por pedido.`);
  }

  const delimiter = options.delimiter ?? ",";
  const includeBom = options.includeBom ?? true;
  const lines: string[] = [];

  lines.push(columns.map((c) => quoteCsvField(escapeFormulaPrefix(c.header), delimiter)).join(delimiter));

  for (const row of rows) {
    const cells = columns.map((col) => {
      const text = formatDisplayValue(col.accessor(row), col.format);
      return quoteCsvField(escapeFormulaPrefix(text), delimiter);
    });
    lines.push(cells.join(delimiter));
  }

  const body = lines.join("\r\n");
  const content = includeBom ? `﻿${body}` : body;

  return {
    content,
    filename: `${template.id}.csv`,
    mimeType: "text/csv; charset=utf-8",
    rowCount: rows.length,
  };
}
