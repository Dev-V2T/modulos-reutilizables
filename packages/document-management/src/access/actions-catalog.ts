/**
 * Catálogo de `ActionRef` (strings de `@modulos/security-core`) para las
 * operaciones documentales. Centralizado acá para que la Server Action
 * (`security/authorized-actions.ts`) y el registro de policies
 * (`registerDocumentManagementPolicies()` más abajo) usen exactamente el
 * mismo string — mismo criterio documentado en
 * `@modulos/user-management/src/actions-catalog.ts`.
 *
 * Formato plano `"documents.<verbo>"`, sin namespacing adicional por
 * carpeta/categoría: la carpeta es agrupación de UI (ver `types.ts`,
 * `Document.folderId`), nunca parte de la identidad de una acción de
 * autorización.
 */
export const DOCUMENT_MANAGEMENT_ACTIONS = {
  DOCUMENTS_CREATE: "documents.create",
  DOCUMENTS_VIEW: "documents.view",
  DOCUMENTS_EDIT: "documents.edit",
  DOCUMENTS_DELETE: "documents.delete",
  DOCUMENTS_MANAGE_ACL: "documents.manage_acl",
  DOCUMENTS_UPLOAD_VERSION: "documents.upload_version",
} as const;
