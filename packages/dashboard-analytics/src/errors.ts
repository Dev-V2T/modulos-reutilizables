/**
 * Vocabulario de error propio de este paquete — NO el `ErrorCode` de
 * `@modulos/security-core` (mismo criterio que `ReportExportError` en
 * `@modulos/reports-export`, ver su README punto 2). Solo
 * `src/security/dashboard-kpi-action.ts` (que ya requiere `security-core`)
 * traduce con `toSecurityCoreErrorCode()`.
 */
export type DashboardAnalyticsErrorCode =
  | "KPI_NOT_FOUND"
  | "INVALID_KPI_DEFINITION"
  | "SCOPE_NOT_DEFINED"
  | "SCOPE_DENIED"
  | "MISSING_SCOPE_RESOLVER"
  | "INVALID_PERIOD"
  | "PROVIDER_ERROR";

export class DashboardAnalyticsError extends Error {
  readonly code: DashboardAnalyticsErrorCode;

  constructor(code: DashboardAnalyticsErrorCode, message: string, cause?: unknown) {
    super(message, cause !== undefined ? { cause } : undefined);
    this.name = "DashboardAnalyticsError";
    this.code = code;
  }
}
