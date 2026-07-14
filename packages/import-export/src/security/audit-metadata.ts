import type { ImportReport, RowErrorCode } from "../types.js";

export interface ImportAuditContext {
  templateId: string;
  report: ImportReport;
}

/**
 * Metadata de auditoría de un import. Deliberadamente NUNCA incluye
 * `RowError.message` ni `RowError.field` de forma literal — a diferencia de
 * `reports-export` (que solo audita la FORMA de un export sobre datos ya
 * existentes), acá `RowError.message` con frecuencia EMBEBE un fragmento
 * del valor crudo que vino en el archivo (ver `core/row-validator.ts`,
 * ej. `"'email' debe ser un email válido (recibido: '...')"`), pensado para
 * mostrárselo de vuelta al MISMO usuario que subió el archivo, no para
 * quedar en un log de auditoría de retención larga que otros admins pueden
 * leer. Auditar el mensaje completo sería, en la práctica, filtrar datos
 * de negocio (potencialmente PII) del archivo hacia el audit trail — el
 * mismo tipo de fuga que `reports-export` evita para el contenido de un
 * export. Se audita solo un TALLY por código de error (cuántas filas
 * fallaron con `TYPE_MISMATCH`, cuántas con `DUPLICATE_IN_FILE`, etc.), sin
 * ningún valor ni mensaje textual. Ver README §"Auditoría".
 */
export function buildImportAuditMetadata(ctx: ImportAuditContext): Record<string, unknown> {
  const errorCodeTally: Partial<Record<RowErrorCode, number>> = {};
  for (const error of ctx.report.errors) {
    errorCodeTally[error.code] = (errorCodeTally[error.code] ?? 0) + 1;
  }

  return {
    templateId: ctx.templateId,
    totalRows: ctx.report.totalRows,
    validRows: ctx.report.validRows,
    errorRows: ctx.report.errorRows,
    committed: ctx.report.committed,
    insertedCount: ctx.report.insertedCount,
    updatedCount: ctx.report.updatedCount,
    skippedCount: ctx.report.skippedCount,
    sourceFileHash: ctx.report.sourceFileHash,
    errorCodeTally,
  };
}

export interface ExportAuditContext {
  templateId: string;
  rowCount: number;
  columns: readonly string[];
}

/**
 * Metadata de auditoría de un export. Mismo criterio que
 * `buildExportAuditMetadata` de `@modulos/reports-export`: solo la FORMA
 * del export (qué plantilla, cuántas filas, qué columnas), nunca el
 * contenido de las filas — este paquete no tiene ningún modelo sobre qué
 * es sensible dentro de una fila de negocio arbitraria.
 */
export function buildExportAuditMetadata(ctx: ExportAuditContext): Record<string, unknown> {
  return {
    templateId: ctx.templateId,
    rowCount: ctx.rowCount,
    columnCount: ctx.columns.length,
    columns: [...ctx.columns],
  };
}
