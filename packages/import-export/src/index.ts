/**
 * Barrel público del núcleo de `import-export`. NO importa "next" ni
 * "@modulos/security-core" en ningún punto de este grafo — ver
 * `tsup.config.ts`. Para la integración con Server Actions autorizadas +
 * auditadas, importar desde el subpath `@modulos/import-export/security`.
 */
export * from "./types.js";
export * from "./errors.js";
export { stripBomAndValidateUtf8 } from "./core/encoding-guard.js";
export { parseCsv, type ParsedCsv, type ParsedCsvRow } from "./core/csv-parser.js";
export { validateRow, type RowValidationResult } from "./core/row-validator.js";
export { validateImport, commitImport, type ImportValidationResult } from "./core/csv-importer.js";
export { exportToCsv, escapeFormulaPrefix } from "./core/csv-exporter.js";
export {
  DEFAULT_MAX_FILE_BYTES,
  DEFAULT_MAX_ROWS,
  DEFAULT_BATCH_SIZE,
  DEFAULT_MAX_ERROR_RATE,
  DEFAULT_MAX_EXPORT_ROWS,
} from "./core/limits.js";
