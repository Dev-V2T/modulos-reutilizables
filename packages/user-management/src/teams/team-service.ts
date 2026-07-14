import "server-only";
import { z } from "zod";
import { authedAction, type ActionDeps } from "@modulos/security-core";
import { strictObject, uuidSchema } from "@modulos/security-core/validation";

import type { Team, TeamMembership } from "../types.js";
import { USER_MANAGEMENT_ACTIONS } from "../actions-catalog.js";
import { NotImplementedError } from "../errors.js";

/** Ver comentario de cabecera en `organizations/organization-service.ts`:
 * mismo patrón de stub (wiring real de `authedAction()`, handler pendiente). */

const createTeamSchema = strictObject({
  organizationId: uuidSchema,
  name: z.string().min(1).max(200),
  parentTeamId: uuidSchema.nullable().optional(),
});

/**
 * Crea un equipo dentro de una organización. Debe:
 *   1. Cargar la organización (para la PolicyFn `isOrgMember` + rol mínimo
 *      `admin`) vía `loadResource`.
 *   2. Si viene `parentTeamId`, cargar ese equipo y llamar
 *      `membership/rules.ts#assertTeamParentSameOrg` ANTES de insertar —
 *      nunca confiar solo en que el cliente mandó el `organizationId`
 *      correcto.
 *   3. Insertar en `teams`.
 */
export function createTeam(deps: ActionDeps = {}) {
  return authedAction<z.infer<typeof createTeamSchema>, { organizationId: string }, Team>(
    {
      action: USER_MANAGEMENT_ACTIONS.TEAM_CREATE,
      schema: createTeamSchema,
      loadResource: async (_input) => {
        // TODO impl: verificar que `input.organizationId` exista y no esté
        // archivada (undefined -> NOT_FOUND automático); si viene
        // `parentTeamId`, cargarlo también y validar con
        // `assertTeamParentSameOrg` antes del insert en el handler.
        throw new NotImplementedError("createTeam.loadResource");
      },
      handler: async (_input, _org, _subject) => {
        throw new NotImplementedError("createTeam.handler");
      },
    },
    deps
  );
}

const updateTeamSchema = strictObject({
  id: uuidSchema,
  name: z.string().min(1).max(200).optional(),
});

export function updateTeam(deps: ActionDeps = {}) {
  return authedAction<z.infer<typeof updateTeamSchema>, Team, Team>(
    {
      action: USER_MANAGEMENT_ACTIONS.TEAM_UPDATE,
      schema: updateTeamSchema,
      loadResource: async (_input) => {
        throw new NotImplementedError("updateTeam.loadResource");
      },
      handler: async (_input, _team, _subject) => {
        throw new NotImplementedError("updateTeam.handler");
      },
    },
    deps
  );
}

const archiveTeamSchema = strictObject({ id: uuidSchema });

/** Archiva un equipo. Debe rechazar (CONFLICT) si tiene sub-equipos activos
 * — igual decisión pendiente que `archiveOrganization` sobre cascada vs.
 * exigir archivar hijos primero. */
export function archiveTeam(deps: ActionDeps = {}) {
  return authedAction<z.infer<typeof archiveTeamSchema>, Team, { id: string }>(
    {
      action: USER_MANAGEMENT_ACTIONS.TEAM_ARCHIVE,
      schema: archiveTeamSchema,
      loadResource: async (_input) => {
        throw new NotImplementedError("archiveTeam.loadResource");
      },
      handler: async (_input, _team, _subject) => {
        throw new NotImplementedError("archiveTeam.handler");
      },
    },
    deps
  );
}

const moveTeamSchema = strictObject({
  id: uuidSchema,
  newParentTeamId: uuidSchema.nullable(),
});

/** Reasigna el padre de un equipo. Debe llamar
 * `hierarchy/org-tree.ts#assertNoCycle` (con los equipos de la MISMA
 * organización) y `membership/rules.ts#assertTeamParentSameOrg` antes de
 * escribir — en ese orden, porque el segundo asume que ya se resolvió cuál
 * es el nuevo padre real. */
export function moveTeam(deps: ActionDeps = {}) {
  return authedAction<z.infer<typeof moveTeamSchema>, Team, Team>(
    {
      action: USER_MANAGEMENT_ACTIONS.TEAM_MOVE,
      schema: moveTeamSchema,
      loadResource: async (_input) => {
        throw new NotImplementedError("moveTeam.loadResource");
      },
      handler: async (_input, _team, _subject) => {
        throw new NotImplementedError("moveTeam.handler");
      },
    },
    deps
  );
}

const addTeamMemberSchema = strictObject({
  teamId: uuidSchema,
  userId: uuidSchema,
  /** `TEAM_ROLES` (`roles.ts`) es el vocabulario por defecto ("member"/"lead");
   * se valida acá solo como string no vacío para no cerrar la puerta a un
   * rol custom de equipo — ver `OrgRole`/`TeamRole` en `types.ts`. */
  role: z.string().min(1).default("member"),
});

/**
 * Agrega un usuario a un equipo. Debe verificar PRIMERO
 * `membership/rules.ts#hasActiveOrgMembership(members, userId,
 * team.organizationId)` — un usuario no puede estar en un equipo sin antes
 * ser miembro activo de la organización dueña (invariante documentada en
 * `TeamMembership`, `types.ts`). Si no la tiene, CONFLICT (no agregarlo
 * automáticamente a la organización: eso requiere una invitación explícita
 * o una decisión de producto separada).
 */
export function addTeamMember(deps: ActionDeps = {}) {
  return authedAction<z.infer<typeof addTeamMemberSchema>, Team, TeamMembership>(
    {
      action: USER_MANAGEMENT_ACTIONS.TEAM_MEMBERS_ADD,
      schema: addTeamMemberSchema,
      loadResource: async (_input) => {
        throw new NotImplementedError("addTeamMember.loadResource");
      },
      handler: async (_input, _team, _subject) => {
        throw new NotImplementedError("addTeamMember.handler");
      },
    },
    deps
  );
}

const removeTeamMemberSchema = strictObject({ teamId: uuidSchema, userId: uuidSchema });

export function removeTeamMember(deps: ActionDeps = {}) {
  return authedAction<z.infer<typeof removeTeamMemberSchema>, Team, { removed: true }>(
    {
      action: USER_MANAGEMENT_ACTIONS.TEAM_MEMBERS_REMOVE,
      schema: removeTeamMemberSchema,
      loadResource: async (_input) => {
        throw new NotImplementedError("removeTeamMember.loadResource");
      },
      handler: async (_input, _team, _subject) => {
        throw new NotImplementedError("removeTeamMember.handler");
      },
    },
    deps
  );
}
