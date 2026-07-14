import { registerPolicy, hasPolicy, type PolicyFn } from "@modulos/security-core/authz";
import { isDescendantOf } from "../hierarchy/org-tree.js";
import type { HierarchyNode } from "../types.js";
import { USER_MANAGEMENT_ACTIONS } from "../actions-catalog.js";

/**
 * Factories de `PolicyFn` (contrato de `@modulos/security-core/authz`,
 * ver `security-core/src/authz/types.ts`) para el ReBAC de jerarquía
 * organizacional. Se implementan completas (no como stub): son
 * composición pura sobre un puerto inyectado (`MembershipLookup`), sin
 * ninguna dependencia de Postgres concreta — el mismo criterio que
 * `hierarchy/org-tree.ts`.
 *
 * `MembershipLookup` es el ÚNICO punto donde este paquete asume que existe
 * una capa de datos real. La app consumidora (o un futuro
 * `membership/repository.ts` de este mismo paquete) provee una
 * implementación concreta contra Supabase; acá solo se define el contrato
 * y cómo se combina con el árbol de organizaciones.
 */
export interface MembershipLookup {
  /** true si `userId` tiene una `OrganizationMembership` activa en
   * `organizationId`, con rol >= `minimumRole` si se especifica. */
  isOrgMember(userId: string, organizationId: string, minimumRole?: string): Promise<boolean>;
  /** Lista `{ id, parentId }` de TODAS las organizaciones relevantes para
   * resolver ancestros/descendientes (típicamente: todas las de un mismo
   * árbol raíz). Se pasa a `hierarchy/org-tree.ts` tal cual. */
  loadOrganizationNodes(): Promise<HierarchyNode[]>;
}

/**
 * PolicyFn para acciones cuyo `resource` es `{ organizationId: string }`
 * (o cualquier forma que lo incluya): permite si el subject es miembro
 * activo de ESA organización exacta, con rol mínimo opcional. Es la
 * PolicyFn más común del paquete — cubre `team.create`, `org.update`, etc.
 */
export function createOrgScopedPolicy<R extends { organizationId: string }>(
  lookup: MembershipLookup,
  minimumRole?: string
): PolicyFn<R> {
  return async (subject, _action, resource) => {
    return lookup.isOrgMember(subject.id, resource.organizationId, minimumRole);
  };
}

/**
 * Variante jerárquica: permite si el subject es miembro (con rol mínimo)
 * de la organización del recurso, O de cualquier ANCESTRO de esa
 * organización en el árbol — modela el caso "un admin del holding puede
 * administrar las subsidiarias" sin que se le dé membresía explícita en
 * cada una. Costo: una carga de `loadOrganizationNodes()` por evaluación
 * (ver README §"Decisiones y supuestos" sobre por qué no se cachea acá:
 * cachear invalidaciones de jerarquía es responsabilidad de la capa de
 * datos, no de la PolicyFn).
 */
export function createOrgHierarchyPolicy<R extends { organizationId: string }>(
  lookup: MembershipLookup,
  minimumRole?: string
): PolicyFn<R> {
  return async (subject, _action, resource) => {
    if (await lookup.isOrgMember(subject.id, resource.organizationId, minimumRole)) {
      return true;
    }
    const nodes = await lookup.loadOrganizationNodes();
    for (const nodeId of nodes.map((n) => n.id)) {
      if (nodeId === resource.organizationId) continue;
      const isAncestor = isDescendantOf(resource.organizationId, nodeId, nodes);
      if (isAncestor && (await lookup.isOrgMember(subject.id, nodeId, minimumRole))) {
        return true;
      }
    }
    return false;
  };
}

/**
 * Registra en el registry de `security-core` las PolicyFn por defecto para
 * TODAS las acciones de `USER_MANAGEMENT_ACTIONS` que operan sobre un
 * recurso con `organizationId`. Pensado para llamarse una sola vez al boot
 * de la app (mismo lugar/momento que las policies propias del proyecto —
 * ver README de `security-core`, "Poblar el registry de autorización al
 * boot"). Acciones deliberadamente NO registradas acá:
 *
 *   - `INVITATIONS_ACCEPT`: no debe tener PolicyFn (ver comentario en
 *     `invitations/invitation-service.ts`); registrarla por error
 *     rompería el flujo de aceptación para no-miembros legítimos.
 *   - `ORG_CREATE`: el `resource` puede ser `null` (creación de
 *     organización raíz) o una `Organization` (creación de subsidiaria) —
 *     no encaja en la forma `{ organizationId }` de las demás. Un proyecto
 *     que permita jerarquías de creación debe registrar su propia PolicyFn
 *     para `org.create` que maneje el caso `resource === null` (permitir
 *     con solo el permiso RBAC) vs. `resource` siendo la organización padre
 *     (exigir rol admin en ella).
 *
 * No lanza si alguna acción ya tiene una policy registrada externamente:
 * a diferencia de `registerPolicy()` (que SÍ falla fuerte ante
 * doble-registro), esta función solo registra las acciones que todavía no
 * tienen nada — así un proyecto puede llamarla y luego sobreescribir
 * puntualmente con su propia policy más específica para una acción
 * concreta, sin reordenar llamadas con cuidado.
 */
export function registerUserManagementPolicies(
  lookup: MembershipLookup,
  opts: { hierarchical?: boolean } = {}
): void {
  function makePolicy(minimumRole?: string): PolicyFn<{ organizationId: string }> {
    return opts.hierarchical
      ? createOrgHierarchyPolicy(lookup, minimumRole)
      : createOrgScopedPolicy(lookup, minimumRole);
  }

  const registrations: Array<[string, string | undefined]> = [
    [USER_MANAGEMENT_ACTIONS.ORG_READ, undefined],
    [USER_MANAGEMENT_ACTIONS.ORG_UPDATE, "admin"],
    [USER_MANAGEMENT_ACTIONS.ORG_ARCHIVE, "owner"],
    [USER_MANAGEMENT_ACTIONS.ORG_MOVE, "owner"],
    [USER_MANAGEMENT_ACTIONS.TEAM_CREATE, "admin"],
    [USER_MANAGEMENT_ACTIONS.TEAM_MEMBERS_ADD, "admin"],
    [USER_MANAGEMENT_ACTIONS.TEAM_MEMBERS_REMOVE, "admin"],
    [USER_MANAGEMENT_ACTIONS.ORG_MEMBERS_INVITE, "admin"],
    [USER_MANAGEMENT_ACTIONS.ORG_MEMBERS_REMOVE, "admin"],
    [USER_MANAGEMENT_ACTIONS.ORG_MEMBERS_ROLE_UPDATE, "admin"],
    [USER_MANAGEMENT_ACTIONS.ORG_MEMBERS_TRANSFER_OWNERSHIP, "owner"],
    [USER_MANAGEMENT_ACTIONS.ORG_INVITATIONS_CREATE, "admin"],
    [USER_MANAGEMENT_ACTIONS.ORG_INVITATIONS_REVOKE, "admin"],
    [USER_MANAGEMENT_ACTIONS.ORG_INVITATIONS_RESEND, "admin"],
  ];

  for (const [action, minimumRole] of registrations) {
    // `hasPolicy` (de security-core) es el punto único que ya sabe cómo
    // normaliza sus keys internamente (`permKey`) — se reutiliza en vez de
    // duplicar esa lógica acá.
    if (hasPolicy(action)) continue;
    registerPolicy(action, makePolicy(minimumRole));
  }
}
