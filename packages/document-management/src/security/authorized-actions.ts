import "server-only";
import { z, type ZodType } from "zod";
import {
  authedAction,
  AppError,
  type ActionDeps,
  type ActionRef,
  type ErrorCode,
} from "@modulos/security-core";

import type { Document, DocumentAclEntry, DocumentStatus, DocumentVersion } from "../types.js";
import type { DocumentManagementErrorCode } from "../result.js";
import type { DocumentStore } from "../core/document-service.js";
import type { DocumentVersionService } from "../versioning/version-service.js";
import type { CreateVersionInput } from "../versioning/types.js";
import type { DocumentAclStore } from "../access/types.js";
import { DOCUMENT_MANAGEMENT_ACTIONS } from "../access/actions-catalog.js";

/**
 * Mismo criterio que `toSecurityCoreErrorCode()` en
 * `@modulos/scheduling/src/security/authorized-actions.ts`: el núcleo usa
 * su propio `DocumentManagementErrorCode`; solo este borde (que cruza a un
 * cliente vía `authedAction()`) lo reduce al vocabulario cerrado de
 * `security-core`. Los cinco códigos de este paquete son un subconjunto
 * exacto de `ErrorCode`, así que el mapeo es 1:1 — se deja explícito (en
 * vez de un cast) para que agregar un código nuevo a
 * `DocumentManagementErrorCode` sin actualizar acá falle en compilación
 * (`_exhaustive: never`).
 */
function toSecurityCoreErrorCode(code: DocumentManagementErrorCode): ErrorCode {
  switch (code) {
    case "VALIDATION_ERROR":
      return "VALIDATION_ERROR";
    case "NOT_FOUND":
      return "NOT_FOUND";
    case "CONFLICT":
      return "CONFLICT";
    case "FORBIDDEN":
      return "FORBIDDEN";
    case "INTERNAL_ERROR":
      return "INTERNAL_ERROR";
    default: {
      const _exhaustive: never = code;
      return _exhaustive;
    }
  }
}

// El `Document` completo ya satisface estructuralmente `DocumentAccessResource`
// (`{ id: string; ownerId?: string }`, ver `access/types.ts`): `can()` puede
// recibirlo tal cual como `resource`, sin ningún mapeo intermedio.

// ---------------------------------------------------------------------------
// 1. Subir una versión nueva
// ---------------------------------------------------------------------------

const uploadVersionSchema = z.strictObject({
  documentId: z.uuid(),
  storagePath: z.string().min(1),
  mimeType: z.string().min(1),
  sizeBytes: z.number().int().positive(),
  checksumSha256: z.string().length(64),
  changeNote: z.string().max(2000).optional(),
}) satisfies ZodType<Omit<CreateVersionInput, "createdBy">>;

export interface UploadDocumentVersionActionConfig {
  /** `ActionRef` a exigir, ej. "documents.upload_version" o directamente
   * "documents.edit" — ver comentario en `access/policy.ts` sobre por qué
   * `registerDocumentManagementPolicies()` no registra una `PolicyFn`
   * propia para "documents.upload_version" (reusa la de "edit" si el
   * proyecto la registra con ese mismo string). */
  action: ActionRef;
  versionService: DocumentVersionService;
  documentStore: Pick<DocumentStore, "findById">;
  deps?: ActionDeps;
}

/**
 * STUB de composición — el cableado (Zod -> loadResource -> can() ->
 * handler -> Result de security-core) es correcto en TIPOS y DISEÑO, pero
 * `config.versionService.addVersion()` sigue siendo un stub en
 * `versioning/version-service.ts`: invocarla en runtime hoy propaga su
 * error "no implementado". Se deja así, en vez de un stub que solo lanza,
 * para documentar EXACTAMENTE cómo se espera integrar `security-core` una
 * vez que el servicio subyacente tenga cuerpo real (mismo criterio que
 * `createScheduleAppointmentAction()` en `@modulos/scheduling`).
 */
export function createUploadDocumentVersionAction(config: UploadDocumentVersionActionConfig) {
  const action = authedAction<z.infer<typeof uploadVersionSchema>, Document, DocumentVersion>(
    {
      action: config.action,
      schema: uploadVersionSchema,
      loadResource: async (input) => config.documentStore.findById(input.documentId),
      handler: async (input, _document, subject) => {
        const result = await config.versionService.addVersion({ ...input, createdBy: subject.id });
        if (!result.ok) {
          throw new AppError(
            toSecurityCoreErrorCode(result.error.code),
            result.error.message,
            result.error.fieldErrors
          );
        }
        return result.data;
      },
      auditMetadata: (input) => ({ documentId: input.documentId }),
    },
    config.deps ?? {}
  );

  return (raw: unknown) => action(raw);
}

// ---------------------------------------------------------------------------
// 2. Otorgar acceso a un documento (ACL)
// ---------------------------------------------------------------------------

const grantAccessSchema = z.strictObject({
  documentId: z.uuid(),
  principalType: z.enum(["user", "role", "team"]),
  principalId: z.string().min(1),
  permission: z.enum(["view", "edit", "manage_acl", "delete"]),
  expiresAt: z.iso.datetime().optional(),
});

export interface GrantDocumentAccessActionConfig {
  /** Default recomendado: `DOCUMENT_MANAGEMENT_ACTIONS.DOCUMENTS_MANAGE_ACL`. */
  action: ActionRef;
  aclStore: DocumentAclStore;
  documentStore: Pick<DocumentStore, "findById">;
  deps?: ActionDeps;
}

/**
 * STUB de composición, mismo criterio que `createUploadDocumentVersionAction()`.
 * `config.aclStore.grant()` es una implementación real que el proyecto
 * consumidor provee (no hay stub que resolver acá del lado de este
 * paquete) — lo que SÍ documenta el diseño es que otorgar acceso a un
 * documento es en sí mismo una acción gateada por `can()` con la policy
 * "manage_acl" (ver `access/policy.ts`): quien no tiene ya `manage_acl`
 * sobre el documento no puede otorgárselo a otros ni a sí mismo.
 */
export function createGrantDocumentAccessAction(config: GrantDocumentAccessActionConfig) {
  const action = authedAction<z.infer<typeof grantAccessSchema>, Document, DocumentAclEntry>(
    {
      action: config.action,
      schema: grantAccessSchema,
      loadResource: async (input) => config.documentStore.findById(input.documentId),
      handler: async (input, _document, subject) => {
        return config.aclStore.grant({
          documentId: input.documentId,
          principalType: input.principalType,
          principalId: input.principalId,
          permission: input.permission,
          expiresAt: input.expiresAt,
          grantedBy: subject.id,
        });
      },
      auditMetadata: (input) => ({
        documentId: input.documentId,
        principalType: input.principalType,
        permission: input.permission,
      }),
    },
    config.deps ?? {}
  );

  return (raw: unknown) => action(raw);
}

// ---------------------------------------------------------------------------
// 3. Archivar un documento
// ---------------------------------------------------------------------------

const archiveDocumentSchema = z.strictObject({
  id: z.uuid(),
});

export interface ArchiveDocumentActionConfig {
  /** Default recomendado: `DOCUMENT_MANAGEMENT_ACTIONS.DOCUMENTS_DELETE` —
   * archivar se trata como la operación más sensible del ciclo de vida
   * (deliberadamente MÁS estricta que "edit"), ver README §"Decisiones y
   * supuestos". */
  action: ActionRef;
  documentStore: Pick<DocumentStore, "findById" | "update">;
  deps?: ActionDeps;
}

/**
 * STUB de composición. A diferencia de `DocumentService.setStatus()` (que
 * vive en el núcleo agnóstico de Next y además cancela alertas
 * pendientes), esta función es el borde autorizado mínimo: valida input,
 * carga el documento, verifica `can()`, y aplica el cambio de `status` vía
 * `documentStore.update()` directamente. Un proyecto que también necesite
 * la cancelación de alertas debería preferir envolver
 * `DocumentService.setStatus()` con este mismo patrón en vez de llamar a
 * `documentStore.update()` a mano — se deja así de simple en el esqueleto
 * para no forzar a este subpath (`/security`) a depender del núcleo
 * (`core/document-service.ts`) más de lo necesario.
 */
export function createArchiveDocumentAction(config: ArchiveDocumentActionConfig) {
  const action = authedAction<z.infer<typeof archiveDocumentSchema>, Document, Document>(
    {
      action: config.action,
      schema: archiveDocumentSchema,
      loadResource: async (input) => config.documentStore.findById(input.id),
      handler: async (input) => {
        const updated = await config.documentStore.update(input.id, {
          status: "archived" as DocumentStatus,
        });
        if (!updated) {
          throw new AppError("NOT_FOUND");
        }
        return updated;
      },
      auditMetadata: (input) => ({ documentId: input.id }),
    },
    config.deps ?? {}
  );

  return (raw: unknown) => action(raw);
}

export { DOCUMENT_MANAGEMENT_ACTIONS };
