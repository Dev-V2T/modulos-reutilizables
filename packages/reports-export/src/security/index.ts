/**
 * Subpath opcional (`@modulos/reports-export/security`): SOLO importar desde
 * acá si se necesita exponer la generación de un reporte como Server Action
 * autorizada + auditada. A diferencia del entry principal, este módulo
 * arrastra transitivamente "next"/"server-only"/`@modulos/security-core`
 * (vía `authedAction()`) — ver `tsup.config.ts` y README §"Decisiones y
 * supuestos".
 */
export {
  createReportExportAction,
  type CreateReportExportActionConfig,
  type ReportExportActionInput,
  type ExportActionOutput,
} from "./export-action.js";
export { buildExportAuditMetadata, type ExportAuditContext } from "./audit-metadata.js";
