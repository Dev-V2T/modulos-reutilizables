import "server-only";
import { z } from "zod";
import { authedAction, type ActionDeps } from "@modulos/security-core";
import { strictObject, uuidSchema } from "@modulos/security-core/validation";

import type { OrganizationMembership, OrgRole } from "../types.js";
import { USER_MANAGEMENT_ACTIONS } from "../actions-catalog.js";
import { NotImplementedError } from "../errors.js";

/**
 * Gestión de membresías EXISTENTES a nivel organización (alta de miembros
 * vía invitación vive en `invitations/invitation-service.ts` — acá solo hay
 * remove/cambio de rol/transferencia de titularidad, operaciones sobre una
 * membresía que ya existe). Ver comentario de cabecera en
 * `organizations/organization-service.ts` para el patrón general de stub.
 */

const removeMemberSchema = strictObject({ organizationId: uuidSchema, userId: uuidSchema });

/**
 * Remueve a un miembro de la organización (y, en cascada, de todos los
 * equipos de esa organización a los que pertenezca — un usuario no puede
 * quedar en un `TeamMembership` de una organización de la que ya no es
 * miembro). Debe:
 *   1. Cargar todas las membresías activas de la organización.
 *   2. Llamar `membership/rules.ts#assertNotLastOwner(members, userId,
 *      organizationId)` ANTES de escribir.
 *   3. Borrar (o marcar `status: "suspended"`, según se decida cascada
 *      soft-delete vs. hard-delete — ver README) la membresía y sus
 *      `TeamMembership` asociadas.
 */
export function removeMember(deps: ActionDeps = {}) {
  return authedAction<
    z.infer<typeof removeMemberSchema>,
    { organizationId: string; members: OrganizationMembership[] },
    { removed: true }
  >(
    {
      action: USER_MANAGEMENT_ACTIONS.ORG_MEMBERS_REMOVE,
      schema: removeMemberSchema,
      loadResource: async (_input) => {
        // TODO impl: cargar { organizationId, members: <membresías activas> }.
        throw new NotImplementedError("removeMember.loadResource");
      },
      handler: async (_input, _resource, _subject) => {
        throw new NotImplementedError("removeMember.handler");
      },
    },
    deps
  );
}

const updateMemberRoleSchema = strictObject({
  organizationId: uuidSchema,
  userId: uuidSchema,
  newRole: z.string().min(1),
});

/**
 * Cambia el rol de un miembro. Debe:
 *   1. Si `newRole` no es `"owner"` y el `userId` ES el único owner activo,
 *      llamar `assertNotLastOwner` (una degradación de rol es, a estos
 *      efectos, equivalente a una remoción).
 *   2. Actualizar `OrganizationMembership.role`.
 *   3. Nota: esto NO actualiza por sí solo `subject.permissions` del
 *      afectado — ese claim se recalcula recién en el próximo refresh de
 *      JWT (ver `sql/claims-hook.sql` y README §"Decisiones y supuestos"
 *      sobre la latencia de propagación de rol -> permisos).
 */
export function updateMemberRole(deps: ActionDeps = {}) {
  return authedAction<
    z.infer<typeof updateMemberRoleSchema>,
    { organizationId: string; members: OrganizationMembership[] },
    OrganizationMembership
  >(
    {
      action: USER_MANAGEMENT_ACTIONS.ORG_MEMBERS_ROLE_UPDATE,
      schema: updateMemberRoleSchema,
      loadResource: async (_input) => {
        throw new NotImplementedError("updateMemberRole.loadResource");
      },
      handler: async (_input, _resource, _subject) => {
        throw new NotImplementedError("updateMemberRole.handler");
      },
    },
    deps
  );
}

const transferOwnershipSchema = strictObject({
  organizationId: uuidSchema,
  newOwnerUserId: uuidSchema,
});

/**
 * Transfiere la titularidad de la organización: promueve a
 * `newOwnerUserId` a `"owner"` y degrada al owner actual (el `subject` que
 * ejecuta la acción) a `"admin"` — en una sola escritura atómica, nunca en
 * dos pasos separados (evitar la ventana donde la organización queda
 * momentáneamente sin ningún owner, o con dos owners si algo falla a
 * mitad de camino). `newOwnerUserId` debe ser ya miembro activo de la
 * organización (`membership/rules.ts#hasActiveOrgMembership`); si no lo es,
 * el flujo correcto es invitarlo primero, no transferir a un no-miembro.
 */
export function transferOwnership(deps: ActionDeps = {}) {
  return authedAction<
    z.infer<typeof transferOwnershipSchema>,
    { organizationId: string; members: OrganizationMembership[] },
    { previousOwnerRole: OrgRole; newOwnerUserId: string }
  >(
    {
      action: USER_MANAGEMENT_ACTIONS.ORG_MEMBERS_TRANSFER_OWNERSHIP,
      schema: transferOwnershipSchema,
      loadResource: async (_input) => {
        throw new NotImplementedError("transferOwnership.loadResource");
      },
      handler: async (_input, _resource, _subject) => {
        throw new NotImplementedError("transferOwnership.handler");
      },
    },
    deps
  );
}
