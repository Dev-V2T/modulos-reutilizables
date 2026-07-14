import type { OrganizationMembership, Team } from "../types.js";
import { orgRoleRank } from "../roles.js";

/**
 * Invariantes de negocio de membresía — PURAS (reciben el estado ya
 * cargado, no tocan Postgres). Se implementan completas porque son
 * la parte del dominio con más riesgo de bug sutil si se deja a medio
 * escribir (ej. "se puede quedar una organización sin ningún owner"), y
 * son triviales de testear unitariamente sin ninguna infraestructura — ver
 * `tests/membership/rules.test.ts`.
 *
 * `membership/membership-service.ts` (el service con I/O real) DEBE llamar
 * a estas funciones antes de escribir, no reimplementar la validación
 * inline junto al `UPDATE`/`DELETE` de Postgres.
 */

/**
 * Lanza si remover/degradar a `userId` dejaría a la organización sin ningún
 * `owner` activo. Una organización con cero owners es un estado
 * irrecuperable por la vía normal de la UI (nadie tendría el permiso de
 * `org.members.role.update` para arreglarlo) — se trata como invariante
 * dura, no como advertencia.
 */
export function assertNotLastOwner(
  members: readonly OrganizationMembership[],
  userId: string,
  organizationId: string
): void {
  const activeOwners = members.filter(
    (m) => m.organizationId === organizationId && m.status === "active" && m.role === "owner"
  );
  const isOnlyOwner = activeOwners.length === 1 && activeOwners[0]?.userId === userId;
  if (isOnlyOwner) {
    throw new Error(
      "[user-management] no se puede remover/degradar al único owner activo de la organización. " +
        "Transferí la titularidad (org.members.transfer_ownership) a otro miembro primero."
    );
  }
}

/** true si el cambio de `fromRole` a `toRole` es una promoción (rank mayor). */
export function isPromotion(fromRole: string, toRole: string): boolean {
  return orgRoleRank(toRole) > orgRoleRank(fromRole);
}

/**
 * Un equipo debe colgar siempre de la MISMA organización que su padre (ver
 * comentario en `types.ts` sobre `Team.parentTeamId`). Lanza si no se
 * cumple. `parentTeam` es `undefined` cuando `parentTeamId` es `null`
 * (equipo raíz) — no hay nada que validar en ese caso.
 */
export function assertTeamParentSameOrg(team: Pick<Team, "organizationId">, parentTeam: Team | undefined): void {
  if (!parentTeam) return;
  if (parentTeam.organizationId !== team.organizationId) {
    throw new Error(
      "[user-management] un equipo no puede tener como padre a un equipo de otra organización " +
        `("${parentTeam.organizationId}" != "${team.organizationId}").`
    );
  }
}

/** true si `userId` ya tiene una membresía activa en `organizationId` —
 * usado antes de aceptar una invitación (evita duplicar la fila) y antes de
 * agregar a alguien a un equipo (ver invariante documentada en
 * `TeamMembership`, README §"Decisiones y supuestos"). */
export function hasActiveOrgMembership(
  members: readonly OrganizationMembership[],
  userId: string,
  organizationId: string
): boolean {
  return members.some(
    (m) => m.userId === userId && m.organizationId === organizationId && m.status === "active"
  );
}
