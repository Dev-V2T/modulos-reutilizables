/**
 * Subpath opcional (`@modulos/import-export/security`): SOLO importar desde
 * acá si se necesita exponer validar/confirmar un import, o generar un
 * export, como Server Actions autorizadas + auditadas. A diferencia del
 * entry principal, este módulo arrastra transitivamente
 * "next"/"server-only"/`@modulos/security-core` — ver `tsup.config.ts` y
 * README §"Decisiones y supuestos".
 */
export {
  createImportValidateAction,
  createImportCommitAction,
  type CreateImportValidateActionConfig,
  type CreateImportCommitActionConfig,
  type ImportActionInput,
  type ImportActionOutput,
} from "./import-action.js";
export {
  createExportAction,
  type CreateExportActionConfig,
  type ExportActionInput,
  type ExportActionOutput,
} from "./export-action.js";
export { buildExportRequestSchema, type ExportRequestInput } from "./export-request-schema.js";
export { buildImportAuditMetadata, type ImportAuditContext, buildExportAuditMetadata, type ExportAuditContext } from "./audit-metadata.js";
export { IMPORT_EXPORT_ACTIONS, type ImportExportActionRef } from "./actions-catalog.js";
