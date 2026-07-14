export type ReportExportErrorCode =
  | "EMPTY_COLUMNS"
  | "UNKNOWN_COLUMN"
  | "TOO_MANY_ROWS"
  | "UNSUPPORTED_FORMAT";

/**
 * Error propio de `reports-export`, separado del `AppError`/`ErrorCode` de
 * `@modulos/security-core` a propósito — el núcleo no depende de
 * `security-core` (ver README §"Decisiones y supuestos", punto 2, mismo
 * criterio que `@modulos/notifications`). Solo `src/security/export-action.ts`
 * (que ya requiere `security-core` de todos modos) traduce esto al
 * `ErrorCode` real vía `toSecurityCoreErrorCode()`.
 */
export class ReportExportError extends Error {
  readonly code: ReportExportErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(code: ReportExportErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "ReportExportError";
    this.code = code;
    this.details = details;
  }
}
