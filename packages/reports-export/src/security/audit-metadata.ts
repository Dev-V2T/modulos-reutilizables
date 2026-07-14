import type { ExportFormat } from "../types.js";

export interface ExportAuditContext {
  reportId: string;
  format: ExportFormat;
  rowCount: number;
  columns: readonly string[];
}

/**
 * Metadata de auditoría de un export. Deliberadamente NUNCA incluye el
 * contenido de las filas exportadas — a diferencia de `notifications`
 * (que enmascara PII puntual como email/teléfono), acá no hay forma segura
 * de "enmascarar parcialmente" datos de negocio arbitrarios: una fila de
 * reporte puede ser cualquier cosa (montos, historiales clínicos, datos de
 * un cliente), y este paquete no tiene ningún modelo sobre qué es sensible
 * en ellas. Se audita únicamente la FORMA del export (qué reporte, qué
 * formato, cuántas filas, qué columnas) — suficiente para responder "¿quién
 * exportó qué reporte, cuándo, y con qué alcance de columnas/filas?" sin
 * duplicar el dato sensible en sí dentro del log de auditoría.
 */
export function buildExportAuditMetadata(ctx: ExportAuditContext): Record<string, unknown> {
  return {
    reportId: ctx.reportId,
    format: ctx.format,
    rowCount: ctx.rowCount,
    columnCount: ctx.columns.length,
    columns: [...ctx.columns],
  };
}
