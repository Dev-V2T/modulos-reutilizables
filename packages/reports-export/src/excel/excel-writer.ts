import ExcelJS from "exceljs";
import type { ColumnDef } from "../types.js";
import { toExcelNativeValue, type FormatOptions } from "../formatters/index.js";
import { escapeFormulaPrefix } from "../csv/csv-writer.js";

export interface ExcelOptions extends FormatOptions {
  title?: string;
  generatedBy?: string;
  generatedAt?: Date;
}

/** Nombres de hoja de Excel: máx. 31 caracteres, sin `\ / ? * [ ] :`. Se
 * recorta/sanitiza en vez de dejar que `exceljs` lance en runtime por un
 * título de reporte con, por ejemplo, una "/" (común en títulos tipo
 * "Ventas 2026/Q1"). */
function sanitizeSheetName(name: string): string {
  const cleaned = name.replace(/[\\/?*[\]:]/g, "-").trim();
  const withFallback = cleaned.length > 0 ? cleaned : "Reporte";
  return withFallback.slice(0, 31);
}

/** Convierte el `width` relativo (peso) de `ColumnDef` al ancho de columna
 * en unidades de `exceljs` (aprox. cantidad de caracteres "0"). Sin `width`
 * declarado, se usa un ancho base razonable derivado del largo del header. */
function toExcelColumnWidth<TRow>(col: ColumnDef<TRow>): number {
  const base = Math.max(col.header.length + 2, 10);
  if (col.width === undefined) return base;
  return Math.max(Math.round(base * col.width), 6);
}

/**
 * Construye un `.xlsx` con exceljs: fila de encabezado en negrita, panel
 * congelado en la fila 1, columnas con `numFmt` real para
 * number/integer/currency/percent/date/datetime (ordenables/sumables en la
 * hoja, no texto pre-formateado), y el mismo guard de inyección de fórmulas
 * que CSV aplicado a cualquier celda de tipo texto (ver README
 * §"Decisiones y supuestos": el vector de "formula injection" no es
 * exclusivo de `.csv` — una celda de texto en `.xlsx` que empieza con `=`
 * también puede ser reinterpretada como fórmula por algunas versiones de
 * Excel/LibreOffice al reabrir el archivo).
 */
export async function buildExcelBuffer<TRow>(
  columns: ColumnDef<TRow>[],
  rows: readonly TRow[],
  options: ExcelOptions = {}
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = options.generatedBy ?? "reports-export";
  workbook.created = options.generatedAt ?? new Date();
  workbook.modified = workbook.created;

  const sheet = workbook.addWorksheet(sanitizeSheetName(options.title ?? "Reporte"));

  sheet.columns = columns.map((col) => ({
    header: col.header,
    key: col.key,
    width: toExcelColumnWidth(col),
  }));

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true };
  headerRow.alignment = { vertical: "middle" };
  sheet.views = [{ state: "frozen", ySplit: 1 }];

  for (const row of rows) {
    // Se computa `toExcelNativeValue()` UNA sola vez por columna (no dos,
    // una para el valor y otra para numFmt/alignment): `accessor()` es una
    // función del consumidor y, aunque el contrato la exige pura (ver
    // `ColumnDef.accessor`), evitar invocarla dos veces por celda es más
    // barato y más robusto ante una implementación que no lo sea del todo.
    const natives = columns.map((col) =>
      toExcelNativeValue(col.accessor(row), col.format ?? "string", {
        locale: col.locale ?? options.locale,
        currency: col.currency ?? options.currency,
        booleanLabels: options.booleanLabels,
      })
    );

    const rowValues: Record<string, string | number | Date | boolean> = {};
    columns.forEach((col, idx) => {
      const native = natives[idx];
      if (!native) return;
      rowValues[col.key] = typeof native.value === "string" ? escapeFormulaPrefix(native.value) : native.value;
    });
    const excelRow = sheet.addRow(rowValues);

    columns.forEach((col, idx) => {
      const native = natives[idx];
      if (!native) return;
      const cell = excelRow.getCell(idx + 1);
      if (native.numFmt) cell.numFmt = native.numFmt;
      if (col.align) cell.alignment = { ...cell.alignment, horizontal: col.align };
    });
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
