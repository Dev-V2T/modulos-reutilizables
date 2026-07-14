import type { OrgRole, TeamRole } from "./types.js";

/**
 * Vocabulario CERRADO de roles de v1 (ver README §"Decisiones y supuestos"
 * punto 1). `OrgRole`/`TeamRole` en `types.ts` quedan abiertos a nivel de
 * tipo (`string & {}`) para no romper a un proyecto que agregue un rol
 * propio, pero estas constantes son las que el resto del paquete (rules,
 * policies, SQL de referencia) asume como jerarquía por defecto.
 *
 * Orden = jerarquía de privilegio (mayor índice = más privilegio). Se usa en
 * `membership/rules.ts` para decidir, por ejemplo, si un cambio de rol es
 * una promoción o una degradación.
 */
export const ORG_ROLES: readonly OrgRole[] = ["viewer", "member", "admin", "owner"];

export const TEAM_ROLES: readonly TeamRole[] = ["member", "lead"];

export function orgRoleRank(role: OrgRole): number {
  const idx = ORG_ROLES.indexOf(role);
  // Un rol custom no reconocido se trata como el de menor privilegio posible
  // (deny-by-default, mismo criterio que `can()` de security-core: ante
  // ambigüedad, la opción más restrictiva).
  return idx === -1 ? -1 : idx;
}

export function isAtLeastOrgRole(role: OrgRole, minimum: OrgRole): boolean {
  return orgRoleRank(role) >= orgRoleRank(minimum);
}

/**
 * Mapeo por defecto rol → permisos de `security-core` (strings de
 * `ActionRef`, ver `actions-catalog.ts`). Este mapeo es SOLO un default de
 * referencia: la fuente de verdad real en producción es la tabla
 * `user_management.role_permissions` (ver `sql/schema.sql`), leída por el
 * Custom Access Token Hook de Supabase al emitir el JWT (ver
 * `sql/claims-hook.sql`). Se exporta este objeto en TS únicamente para:
 *   (a) poblar `sql/schema.sql` con un seed inicial coherente, y
 *   (b) usarlo en tests que arman un `Subject` falso sin tocar SQL.
 */
export const DEFAULT_ORG_ROLE_PERMISSIONS: Readonly<Record<string, readonly string[]>> = {
  viewer: ["org.read", "team.read"],
  member: ["org.read", "team.read", "team.members.read"],
  admin: [
    "org.read",
    "org.update",
    "team.read",
    "team.create",
    "team.update",
    "team.archive",
    "team.move",
    "team.members.add",
    "team.members.remove",
    "org.members.invite",
    "org.members.remove",
    "org.members.role.update",
    "org.invitations.create",
    "org.invitations.revoke",
    "org.invitations.resend",
  ],
  owner: [
    "org.read",
    "org.update",
    "org.archive",
    "org.move",
    "team.read",
    "team.create",
    "team.update",
    "team.archive",
    "team.move",
    "team.members.add",
    "team.members.remove",
    "org.members.invite",
    "org.members.remove",
    "org.members.role.update",
    "org.members.transfer_ownership",
    "org.invitations.create",
    "org.invitations.revoke",
    "org.invitations.resend",
  ],
};
