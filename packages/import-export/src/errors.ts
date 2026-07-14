export type ImportExportErrorCode =
  | "EMPTY_FILE"
  | "FILE_TOO_LARGE"
  | "TOO_MANY_ROWS"
  | "INVALID_ENCODING"
  | "MALFORMED_CSV"
  | "MISSING_REQUIRED_COLUMNS"
  | "UNKNOWN_COLUMNS"
  | "ERROR_RATE_EXCEEDED"
  | "EMPTY_COLUMNS"
  | "UNKNOWN_EXPORT_COLUMN";

/**
 * Error de ARCHIVO COMPLETO (nunca de una fila puntual): se lanza antes de
 * escribir nada y corta todo el procesamiento. Separado del `AppError` de
 * `@modulos/security-core` a propósito — el núcleo no depende de
 * `security-core` (mismo criterio que `@modulos/reports-export`, ver
 * README §"Decisiones y supuestos"). Un problema de UNA fila nunca lanza
 * esta excepción: se acumula como `RowError` en `ImportReport.errors`.
 */
export class ImportExportError extends Error {
  readonly code: ImportExportErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(code: ImportExportErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "ImportExportError";
    this.code = code;
    this.details = details;
  }
}
