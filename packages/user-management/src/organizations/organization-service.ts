import "server-only";
import { z } from "zod";
import { authedAction, type ActionDeps, type Subject } from "@modulos/security-core";
import { strictObject, uuidSchema } from "@modulos/security-core/validation";

import type { Organization } from "../types.js";
import { USER_MANAGEMENT_ACTIONS } from "../actions-catalog.js";
import { NotImplementedError } from "../errors.js";

/**
 * Stubs de las Server Actions de organización. Cada una ya está conectada
 * de verdad a `authedAction()` de `security-core` (Origin check → getUser
 * → Zod `.strict()` → `loadResource` → `can()` → handler → auditoría →
 * `Result<T>`) — lo único que falta es el cuerpo del `handler` (la
 * lectura/escritura real a Postgres vía `@supabase/supabase-js`), marcado
 * explícitamente con `NotImplementedError` y un comentario de qué debe
 * hacer.
 *
 * `deps` (mismo nombre y forma que en `crud-kit`/`security-core`) es la
 * costura de testing: permite inyectar `getCurrentUser`/`auditSink` fake sin
 * un runtime de Next.js real. En producción se omite.
 */

const createOrganizationSchema = strictObject({
  name: z.string().min(1).max(200),
  slug: z
    .string()
    .min(1)
    .max(60)
    .regex(/^[a-z0-9-]+$/, "Solo minúsculas, números y guiones."),
  /** `null`/ausente = organización raíz. Si se provee, DEBE existir y el
   * subject debe tener `org.create` sobre ESE padre (ver README, ReBAC de
   * jerarquía en `policies/register-policies.ts`). */
  parentOrganizationId: uuidSchema.nullable().optional(),
});

/**
 * Crea una organización. Debe:
 *   1. Si viene `parentOrganizationId`, verificar que exista y no esté
 *      archivada (`loadResource` ya lo resuelve — ver abajo).
 *   2. Verificar unicidad de `slug` (constraint UNIQUE en SQL es la defensa
 *      real; acá conviene un chequeo previo para devolver CONFLICT legible
 *      en vez de un error crudo de Postgres).
 *   3. Insertar la fila en `organizations`.
 *   4. Crear la `OrganizationMembership` inicial del creador con rol
 *      `"owner"` — en la MISMA transacción que el insert de la
 *      organización (ninguna organización debe poder existir sin owner, ni
 *      un instante).
 *
 * Nota de tipos sobre `loadResource`: `authedAction()` interpreta
 * `undefined` como "recurso inexistente -> NOT_FOUND automático" (ver
 * `security-core/actions/action-wrapper.ts`). Eso es exactamente lo que
 * queremos cuando SÍ vino `parentOrganizationId` pero no existe. Pero
 * cuando NO vino `parentOrganizationId` (creación de organización raíz) no
 * hay nada que "no encontrar" — por eso el recurso se tipa
 * `Organization | null` y ese caso devuelve `null` (no `undefined`): la
 * PolicyFn ReBAC de `org.create` (`policies/register-policies.ts`) recibe
 * `null` y lo interpreta como "no hay padre que validar, alcanza con el
 * permiso RBAC plano".
 */
export function createOrganization(deps: ActionDeps = {}) {
  return authedAction<z.infer<typeof createOrganizationSchema>, Organization | null, Organization>(
    {
      action: USER_MANAGEMENT_ACTIONS.ORG_CREATE,
      schema: createOrganizationSchema,
      loadResource: async (input) => {
        if (!input.parentOrganizationId) return null;
        // TODO impl: cargar la organización padre por id (o `undefined` si
        // no existe -> NOT_FOUND automático).
        throw new NotImplementedError("createOrganization.loadResource");
      },
      handler: async (_input, _parentOrg, _subject: Subject) => {
        throw new NotImplementedError("createOrganization.handler");
      },
    },
    deps
  );
}

const updateOrganizationSchema = strictObject({
  id: uuidSchema,
  name: z.string().min(1).max(200).optional(),
});

/** Actualiza campos editables (hoy solo `name`; `slug` es inmutable a
 * propósito — ver README). `loadResource` debe traer la organización para
 * la PolicyFn `isOrgMember`/rol mínimo `admin`. */
export function updateOrganization(deps: ActionDeps = {}) {
  return authedAction<z.infer<typeof updateOrganizationSchema>, Organization, Organization>(
    {
      action: USER_MANAGEMENT_ACTIONS.ORG_UPDATE,
      schema: updateOrganizationSchema,
      loadResource: async (_input) => {
        throw new NotImplementedError("updateOrganization.loadResource");
      },
      handler: async (_input, _org, _subject) => {
        throw new NotImplementedError("updateOrganization.handler");
      },
    },
    deps
  );
}

const archiveOrganizationSchema = strictObject({ id: uuidSchema });

/**
 * Archiva (soft-delete) una organización. Debe rechazar (CONFLICT) si tiene
 * organizaciones hijas activas (`hierarchy/org-tree.ts#getDescendantIds`) o
 * equipos activos — decidir explícitamente si se archivan en cascada o se
 * exige archivar el subárbol primero es una decisión de producto que este
 * esqueleto deja abierta (ver README, "Qué falta implementar").
 */
export function archiveOrganization(deps: ActionDeps = {}) {
  return authedAction<z.infer<typeof archiveOrganizationSchema>, Organization, { id: string }>(
    {
      action: USER_MANAGEMENT_ACTIONS.ORG_ARCHIVE,
      schema: archiveOrganizationSchema,
      loadResource: async (_input) => {
        throw new NotImplementedError("archiveOrganization.loadResource");
      },
      handler: async (_input, _org, _subject) => {
        throw new NotImplementedError("archiveOrganization.handler");
      },
    },
    deps
  );
}

const moveOrganizationSchema = strictObject({
  id: uuidSchema,
  newParentOrganizationId: uuidSchema.nullable(),
});

/**
 * Reasigna el padre de una organización dentro del árbol. DEBE llamar a
 * `hierarchy/org-tree.ts#assertNoCycle(id, newParentOrganizationId, nodes)`
 * con el árbol completo cargado antes de escribir — nunca confiar
 * únicamente en una constraint de Postgres para esto (un ciclo entre
 * self-references no es expresable como CHECK constraint simple).
 */
export function moveOrganization(deps: ActionDeps = {}) {
  return authedAction<z.infer<typeof moveOrganizationSchema>, Organization, Organization>(
    {
      action: USER_MANAGEMENT_ACTIONS.ORG_MOVE,
      schema: moveOrganizationSchema,
      loadResource: async (_input) => {
        throw new NotImplementedError("moveOrganization.loadResource");
      },
      handler: async (_input, _org, _subject) => {
        // TODO impl: cargar TODOS los nodos de organización relevantes,
        // llamar assertNoCycle(...), y solo entonces hacer el UPDATE.
        throw new NotImplementedError("moveOrganization.handler");
      },
    },
    deps
  );
}
