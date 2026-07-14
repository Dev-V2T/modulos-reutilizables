import { registerPolicy, hasPolicy, type PolicyFn } from "@modulos/security-core/authz";
import type { DocumentPermission } from "../types.js";
import type { DocumentAccessPolicyConfig, DocumentAccessResource } from "./types.js";
import { DOCUMENT_MANAGEMENT_ACTIONS } from "./actions-catalog.js";

/**
 * Factory de `PolicyFn` (contrato de `@modulos/security-core/authz`) para
 * el ABAC de acceso por documento. Implementada COMPLETA (no un stub): es
 * composición pura sobre los puertos inyectados (`DocumentAclLookup`,
 * `TeamMembershipResolver` opcional) — mismo criterio que
 * `createOrgScopedPolicy()` en `@modulos/user-management`.
 *
 * Orden de evaluación (se detiene en el primer "sí"):
 *   1. Bypass de dueño: `resource.ownerId === subject.id` (ver decisión 2
 *      del README). Si `resource` no trae `ownerId` (ej. una acción que
 *      recibe solo `{ id }`), este paso simplemente no aplica.
 *   2. Entradas de ACL con `principalType: "user"` que matchean
 *      `subject.id`.
 *   3. Entradas de ACL con `principalType: "role"` que matchean alguno de
 *      `subject.roles`.
 *   4. Entradas de ACL con `principalType: "team"`: requiere
 *      `teamMembershipResolver` — si no se proveyó, esas entradas se
 *      IGNORAN (no se interpretan como "sí" ni rompen la evaluación de las
 *      demás entradas), documentado así en vez de lanzar porque un
 *      documento puede tener grants mixtos (user + team) y la ausencia del
 *      resolver no debería negarle acceso a alguien con un grant directo
 *      de usuario.
 *
 * Recuerda: esta PolicyFn es el SEGUNDO filtro de `can()` — el primero
 * (grueso, RBAC) ya exige que `subject.permissions` incluya el
 * `ActionRef` de la acción (ej. "documents.view") ANTES de llegar acá. Ver
 * `security-core/authz/policy-engine.ts`.
 */
export function createDocumentAccessPolicy<R extends DocumentAccessResource>(
  permission: DocumentPermission,
  config: DocumentAccessPolicyConfig
): PolicyFn<R> {
  return async (subject, _action, resource) => {
    if (resource.ownerId && resource.ownerId === subject.id) {
      return true;
    }

    const entries = await config.lookup.listEntriesForDocument(resource.id);

    for (const entry of entries) {
      if (entry.permission !== permission) continue;

      if (entry.principalType === "user" && entry.principalId === subject.id) {
        return true;
      }

      if (entry.principalType === "role" && subject.roles.includes(entry.principalId)) {
        return true;
      }

      if (entry.principalType === "team" && config.teamMembershipResolver) {
        if (await config.teamMembershipResolver.isMember(subject.id, entry.principalId)) {
          return true;
        }
      }
    }

    return false;
  };
}

/**
 * Registra en el registry de `@modulos/security-core` las `PolicyFn` por
 * defecto de este paquete para las cuatro acciones de
 * `DOCUMENT_MANAGEMENT_ACTIONS` cuyo `resource` es un documento puntual
 * (`view`/`edit`/`delete`/`manage_acl`). Pensado para llamarse una sola vez
 * al boot de la app, junto con las policies propias del proyecto — mismo
 * lugar/momento que documenta el README de `security-core`, "Poblar el
 * registry de autorización al boot".
 *
 * Deliberadamente NO registra `DOCUMENTS_CREATE` (el `resource` en esa
 * acción no existe todavía — no hay ACL que consultar sobre un documento
 * que se está creando; el gate ahí es puramente el permiso RBAC grueso, sin
 * `PolicyFn`) ni `DOCUMENTS_UPLOAD_VERSION` (se resuelve con la MISMA
 * policy que `edit`: subir una versión nueva es una forma de edición — la
 * app consumidora puede registrar `DOCUMENTS_UPLOAD_VERSION` explícitamente
 * con `createDocumentAccessPolicy("edit", config)` si prefiere una acción
 * separada).
 *
 * No lanza si alguna acción ya tiene una policy registrada externamente
 * (usa `hasPolicy()` como guarda) — mismo criterio que
 * `registerUserManagementPolicies()`.
 */
export function registerDocumentManagementPolicies(config: DocumentAccessPolicyConfig): void {
  const registrations: Array<[string, DocumentPermission]> = [
    [DOCUMENT_MANAGEMENT_ACTIONS.DOCUMENTS_VIEW, "view"],
    [DOCUMENT_MANAGEMENT_ACTIONS.DOCUMENTS_EDIT, "edit"],
    [DOCUMENT_MANAGEMENT_ACTIONS.DOCUMENTS_DELETE, "delete"],
    [DOCUMENT_MANAGEMENT_ACTIONS.DOCUMENTS_MANAGE_ACL, "manage_acl"],
  ];

  for (const [action, permission] of registrations) {
    if (hasPolicy(action)) continue;
    registerPolicy(action, createDocumentAccessPolicy<DocumentAccessResource>(permission, config));
  }
}
