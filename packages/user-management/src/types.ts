/**
 * Tipos de dominio de `@modulos/user-management`.
 *
 * Convención deliberada: este paquete NO reimplementa `Subject`, `ActionRef`,
 * `PolicyFn` ni `Result<T>` — son de `@modulos/security-core` y se
 * re-exportan (ver `src/index.ts`) para que un consumidor nunca tenga que
 * importar de los dos paquetes para armar una Server Action. `security-core`
 * resuelve QUIÉN es el usuario y SI puede hacer algo; este paquete resuelve
 * QUÉ es una organización/equipo/invitación y cómo se relacionan entre sí.
 *
 * Todas las fechas son ISO 8601 (`string`), igual que `AuditEntry.occurredAt`
 * en security-core — nunca `Date` en los tipos que cruzan el borde de una
 * Server Action (ver README §"Decisiones y supuestos", punto sobre
 * serialización).
 */

/**
 * Rol a nivel organización. Fijo en v1 (no configurable por tenant) — ver
 * README §"Decisiones y supuestos" punto 1. El patrón `string & {}` (igual
 * que `ActionRef`/`Channel` en los otros paquetes del monorepo) preserva el
 * autocompletado de los cuatro roles conocidos sin cerrar la puerta a que un
 * proyecto puntual agregue un quinto rol propio sin tener que hacer un
 * fork del tipo.
 */
export type OrgRole = "owner" | "admin" | "member" | "viewer" | (string & {});

/** Rol a nivel equipo — deliberadamente más chico que `OrgRole`: un equipo
 * no necesita "viewer" propio (ya lo cubre el rol de organización). */
export type TeamRole = "lead" | "member" | (string & {});

export type MembershipStatus = "active" | "suspended";

export type InvitationStatus = "pending" | "accepted" | "revoked" | "expired";

/**
 * Organización (tenant). `parentOrganizationId` habilita jerarquías
 * organizacionales reales (holding → subsidiarias, franquicia → sucursales),
 * no solo el nivel plano "organización → equipos". `null` = raíz del árbol.
 * Ver `src/hierarchy/org-tree.ts` para los helpers que recorren este árbol y
 * `assertNoCycle` para la validación obligatoria antes de aceptar un cambio
 * de padre.
 */
export interface Organization {
  id: string;
  name: string;
  /** Único global (no solo por padre) — simplifica lookups por URL/subdominio. */
  slug: string;
  parentOrganizationId: string | null;
  createdAt: string;
  archivedAt: string | null;
}

/**
 * Equipo dentro de una organización. `parentTeamId` permite sub-equipos
 * (departamento → sub-área) pero SIEMPRE dentro de la misma organización —
 * a propósito no existe forma de que un equipo cuelgue de una organización
 * distinta a la de su padre; `assertTeamParentSameOrg` en
 * `membership/rules.ts` es el guard correspondiente.
 */
export interface Team {
  id: string;
  organizationId: string;
  parentTeamId: string | null;
  name: string;
  createdAt: string;
  archivedAt: string | null;
}

/** Pertenencia de un usuario a una organización, con su rol en ESE nivel. */
export interface OrganizationMembership {
  id: string;
  organizationId: string;
  userId: string;
  role: OrgRole;
  status: MembershipStatus;
  joinedAt: string;
}

/** Pertenencia de un usuario a un equipo. Requiere (se asume, no se valida
 * acá — ver README) que el usuario ya tenga `OrganizationMembership` activa
 * en la organización dueña del equipo; esa invariante se aplica a nivel SQL
 * (constraint/trigger) y/o en el service real, no en este tipo. */
export interface TeamMembership {
  id: string;
  teamId: string;
  userId: string;
  role: TeamRole;
  joinedAt: string;
}

/**
 * Invitación pendiente de aceptación. `tokenHash` — NUNCA el token en claro
 * (ver `src/invitations/token.ts`): el token real solo existe en el email
 * enviado al destinatario y en la memoria del proceso que lo generó.
 * `teamId` es opcional: una invitación puede ser solo a la organización
 * (sin equipo todavía) o directamente a un equipo puntual dentro de ella.
 */
export interface Invitation {
  id: string;
  organizationId: string;
  teamId: string | null;
  email: string;
  role: OrgRole;
  invitedByUserId: string;
  tokenHash: string;
  status: InvitationStatus;
  expiresAt: string;
  createdAt: string;
  acceptedAt: string | null;
  acceptedByUserId: string | null;
}

/** Nodo genérico con forma de árbol — usado por `hierarchy/org-tree.ts` para
 * operar sobre `Organization[]`/`Team[]` sin acoplarse a cuál de los dos es. */
export interface HierarchyNode {
  id: string;
  parentId: string | null;
}

/** Árbol reconstruido en memoria a partir de una lista plana de nodos. */
export interface TreeNode<T extends HierarchyNode> {
  node: T;
  children: TreeNode<T>[];
}
