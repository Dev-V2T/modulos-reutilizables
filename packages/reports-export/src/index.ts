/**
 * Barrel público del núcleo (agnóstico de Next.js/`@modulos/security-core`).
 * El wrapper opcional de Server Action autorizada vive en el subpath
 * `@modulos/reports-export/security` — ver `src/security/index.ts` y
 * `tsup.config.ts` para por qué está separado.
 */

// ---- Tipos base -------------------------------------------------------------
export type {
  ColumnFormat,
  ColumnAlign,
  ColumnDef,
  ExportFormat,
  ReportDefinition,
  ExportOptions,
  ExportResult,
} from "./types.js";

export { ReportExportError, type ReportExportErrorCode } from "./errors.js";

// ---- Formatters ---------------------------------------------------------------
export {
  DEFAULT_LOCALE,
  DEFAULT_CURRENCY,
  defaultAlignForFormat,
  formatDisplayValue,
  toExcelNativeValue,
  type FormatOptions,
  type ExcelNativeValue,
} from "./formatters/index.js";

// ---- Columnas -----------------------------------------------------------------
export { selectColumns } from "./columns/select-columns.js";
export {
  buildExportRequestSchema,
  ALL_EXPORT_FORMATS,
  type ExportRequestInput,
} from "./columns/request-schema.js";

// ---- Writers de formato individual (uso avanzado) ------------------------------
export { buildCsv, escapeFormulaPrefix, type CsvOptions } from "./csv/csv-writer.js";
export { buildExcelBuffer, type ExcelOptions } from "./excel/excel-writer.js";
export { buildPdfBuffer, type PdfOptions } from "./pdf/pdf-table-writer.js";

// ---- Orquestador principal ------------------------------------------------------
export { exportReport, MIME_TYPES } from "./core/report-builder.js";
export { DEFAULT_MAX_ROWS } from "./core/limits.js";
export { slugify, buildFilename } from "./core/filename.js";
