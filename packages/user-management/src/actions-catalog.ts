/**
 * Catálogo de `ActionRef` (strings de `@modulos/security-core`) que este
 * paquete usa en sus `authedAction()`. Centralizarlos acá (en vez de
 * repetir el literal en cada service) evita el typo clásico "el string que
 * registra la PolicyFn no es exactamente el mismo que el que usa la Server
 * Action" — ambos lados deben importar de acá.
 *
 * Formato plano `"<entidad>.<sub-entidad>.<verbo>"`, igual convención que
 * usa el resto del monorepo (ej. `"invoices.delete"` en el README de
 * security-core) — NO el formato `"<resource>:<verbo>"` de `crud-kit`,
 * porque acá no hay un único "resource" por acción (algunas operan sobre
 * la organización, otras sobre un equipo, otras sobre una invitación).
 */
export const USER_MANAGEMENT_ACTIONS = {
  ORG_CREATE: "org.create",
  ORG_READ: "org.read",
  ORG_UPDATE: "org.update",
  ORG_ARCHIVE: "org.archive",
  ORG_MOVE: "org.move",

  TEAM_CREATE: "team.create",
  TEAM_READ: "team.read",
  TEAM_UPDATE: "team.update",
  TEAM_ARCHIVE: "team.archive",
  TEAM_MOVE: "team.move",
  TEAM_MEMBERS_READ: "team.members.read",
  TEAM_MEMBERS_ADD: "team.members.add",
  TEAM_MEMBERS_REMOVE: "team.members.remove",

  ORG_MEMBERS_INVITE: "org.members.invite",
  ORG_MEMBERS_REMOVE: "org.members.remove",
  ORG_MEMBERS_ROLE_UPDATE: "org.members.role.update",
  ORG_MEMBERS_TRANSFER_OWNERSHIP: "org.members.transfer_ownership",

  ORG_INVITATIONS_CREATE: "org.invitations.create",
  ORG_INVITATIONS_REVOKE: "org.invitations.revoke",
  ORG_INVITATIONS_RESEND: "org.invitations.resend",
  /** Sin prefijo `org.`: se acepta ANTES de que el subject sea miembro de la
   * organización (es, de hecho, lo que lo convierte en miembro) — ver
   * README §"Decisiones y supuestos" sobre por qué esta acción no pasa por
   * el mismo `PolicyFn` ReBAC que el resto. */
  INVITATIONS_ACCEPT: "invitations.accept",
} as const;

export type UserManagementActionRef =
  (typeof USER_MANAGEMENT_ACTIONS)[keyof typeof USER_MANAGEMENT_ACTIONS];
