import "server-only";
import { z } from "zod";
import { authedAction, AppError, type ActionDeps } from "@modulos/security-core";
import { strictObject, uuidSchema } from "@modulos/security-core/validation";
import { emailSchema } from "@modulos/security-core/auth";

import type { Invitation } from "../types.js";
import { USER_MANAGEMENT_ACTIONS } from "../actions-catalog.js";
import { NotImplementedError } from "../errors.js";
import { isInvitationExpired } from "./token.js";
// NOTA para quien implemente los handlers: `generateInvitationToken`,
// `hashInvitationToken` y `computeExpiresAt` (también en `./token.js`, ya
// implementadas) son las que hacen falta en `createInvitation.handler` y
// `resendInvitation.handler` — no se importan acá porque este archivo no
// las invoca todavía (solo `isInvitationExpired` se usa ya, en
// `acceptInvitation`).

/**
 * Ver comentario de cabecera en `organizations/organization-service.ts`
 * para el patrón general de stub. Acá además hay una decisión de diseño
 * particular: `acceptInvitation` NO usa la misma PolicyFn ReBAC
 * "es miembro de la organización" que el resto de acciones de este
 * paquete, porque aceptar una invitación es precisamente lo que hace que
 * alguien SE CONVIERTA en miembro — exigir esa membresía de antemano sería
 * circular. Ver `actions-catalog.ts` (acción `invitations.accept`, sin
 * prefijo `org.`) y README §"Decisiones y supuestos".
 */

const createInvitationSchema = strictObject({
  organizationId: uuidSchema,
  teamId: uuidSchema.nullable().optional(),
  email: emailSchema,
  role: z.string().min(1).default("member"),
});

/**
 * Crea una invitación pendiente y devuelve el token EN CLARO (única vez que
 * existe fuera del email) para que el caller (una Route Handler / Server
 * Action de nivel de app) arme el link y dispare el envío vía
 * `@modulos/notifications`. Debe:
 *   1. Cargar la organización (para la PolicyFn ReBAC + rol mínimo admin).
 *   2. Si viene `teamId`, verificar que pertenezca a `organizationId`.
 *   3. Rechazar (CONFLICT) si ya existe una invitación `"pending"` no
 *      expirada para el mismo `(organizationId, email)` — usar
 *      `resendInvitation` en ese caso, no crear una segunda.
 *   4. `generateInvitationToken()` + `hashInvitationToken()` (ya
 *      implementadas en `token.ts`, no hace falta escribir nada nuevo acá);
 *      persistir SOLO el hash.
 *   5. Devolver `{ invitation, rawToken }` — el `rawToken` nunca se
 *      persiste ni se audita (ver `auditMetadata` abajo: se omite
 *      deliberadamente del objeto auditado).
 */
export function createInvitation(deps: ActionDeps = {}) {
  return authedAction<
    z.infer<typeof createInvitationSchema>,
    { organizationId: string },
    { invitation: Invitation; rawToken: string }
  >(
    {
      action: USER_MANAGEMENT_ACTIONS.ORG_INVITATIONS_CREATE,
      schema: createInvitationSchema,
      loadResource: async (_input) => {
        // TODO impl: verificar que `input.organizationId` exista y no esté
        // archivada; devolver `undefined` si no -> NOT_FOUND automático.
        throw new NotImplementedError("createInvitation.loadResource");
      },
      auditMetadata: (input) => ({
        organizationId: input.organizationId,
        teamId: input.teamId ?? null,
        // Nunca incluir `rawToken` ni `email` completo en auditoría (PII) —
        // ver README. Un hash truncado alcanza como correlación.
      }),
      handler: async (_input, _org, _subject) => {
        // TODO impl (usa generateInvitationToken/hashInvitationToken/
        // computeExpiresAt ya implementados en ./token.js):
        //   const rawToken = generateInvitationToken();
        //   const tokenHash = hashInvitationToken(rawToken);
        //   const expiresAt = computeExpiresAt();
        //   ... INSERT en `invitations` con status "pending" ...
        throw new NotImplementedError("createInvitation.handler");
      },
    },
    deps
  );
}

const acceptInvitationSchema = strictObject({
  invitationId: uuidSchema,
  rawToken: z.string().min(1),
});

/**
 * Acepta una invitación. A diferencia del resto de acciones de este
 * paquete, el `subject` autenticado NO necesita ser miembro de nada
 * todavía — solo necesita estar autenticado (cualquier usuario con sesión
 * válida puede intentar aceptar CUALQUIER invitación; lo que decide si
 * tiene éxito es el match de token + email, no `can()`). Por eso
 * `USER_MANAGEMENT_ACTIONS.INVITATIONS_ACCEPT` normalmente NO tiene
 * `PolicyFn` registrada — el permiso base (`"invitations.accept"` en
 * `subject.permissions`) debería estar en el rol por defecto de CUALQUIER
 * usuario autenticado, no solo miembros de una organización particular
 * (ver README §"Decisiones y supuestos").
 *
 * Debe:
 *   1. Cargar la invitación por `invitationId` (NOT_FOUND si no existe).
 *   2. Rechazar (CONFLICT) si `status !== "pending"` o
 *      `isInvitationExpired(invitation.expiresAt)` (marcar `"expired"` en
 *      ese momento si corresponde — lazy expiry, no requiere cron).
 *   3. `verifyInvitationToken(rawToken, invitation.tokenHash)` — si no
 *      matchea, FORBIDDEN (no filtrar "existe pero el token es incorrecto"
 *      vs. "no existe": mismo código de error en ambos casos).
 *   4. Si `subject.email` no coincide con `invitation.email`
 *      (case-insensitive): rechazar. Caso especial documentado en README
 *      (fuente: guías de onboarding) — si el usuario ya tiene cuenta con
 *      OTRO email, no hay forma automática de "reclamar" la invitación;
 *      debe ofrecerse reenviarla a la dirección correcta.
 *   5. Crear `OrganizationMembership` (y `TeamMembership` si
 *      `invitation.teamId`) + marcar la invitación `"accepted"`, en la
 *      misma transacción.
 */
export function acceptInvitation(deps: ActionDeps = {}) {
  return authedAction<z.infer<typeof acceptInvitationSchema>, Invitation, { organizationId: string }>(
    {
      action: USER_MANAGEMENT_ACTIONS.INVITATIONS_ACCEPT,
      schema: acceptInvitationSchema,
      loadResource: async (_input) => {
        throw new NotImplementedError("acceptInvitation.loadResource");
      },
      handler: async (input, invitation, _subject) => {
        if (invitation.status !== "pending" || isInvitationExpired(invitation.expiresAt)) {
          throw new AppError("CONFLICT", "La invitación ya no es válida.");
        }
        void input.rawToken; // TODO impl: verifyInvitationToken(input.rawToken, invitation.tokenHash)
        throw new NotImplementedError("acceptInvitation.handler");
      },
    },
    deps
  );
}

const revokeInvitationSchema = strictObject({ invitationId: uuidSchema });

export function revokeInvitation(deps: ActionDeps = {}) {
  return authedAction<z.infer<typeof revokeInvitationSchema>, Invitation, { revoked: true }>(
    {
      action: USER_MANAGEMENT_ACTIONS.ORG_INVITATIONS_REVOKE,
      schema: revokeInvitationSchema,
      loadResource: async (_input) => {
        throw new NotImplementedError("revokeInvitation.loadResource");
      },
      handler: async (_input, _invitation, _subject) => {
        throw new NotImplementedError("revokeInvitation.handler");
      },
    },
    deps
  );
}

const resendInvitationSchema = strictObject({ invitationId: uuidSchema });

/**
 * Reenvía una invitación pendiente: genera un NUEVO token (invalida el
 * anterior — un solo token válido a la vez por invitación) y extiende
 * `expiresAt`. No crea una fila nueva.
 */
export function resendInvitation(deps: ActionDeps = {}) {
  return authedAction<
    z.infer<typeof resendInvitationSchema>,
    Invitation,
    { invitation: Invitation; rawToken: string }
  >(
    {
      action: USER_MANAGEMENT_ACTIONS.ORG_INVITATIONS_RESEND,
      schema: resendInvitationSchema,
      loadResource: async (_input) => {
        throw new NotImplementedError("resendInvitation.loadResource");
      },
      handler: async (_input, _invitation, _subject) => {
        throw new NotImplementedError("resendInvitation.handler");
      },
    },
    deps
  );
}
