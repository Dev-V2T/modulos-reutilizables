import type { Subject } from "@modulos/security-core/authz";
import type { VisibilityScope } from "../types.js";

/**
 * Costura inyectable para resolver equipos. `@modulos/security-core` es
 * deliberadamente agnóstico de negocio (`Subject` solo tiene
 * id/email/permissions/roles/aal — ver su `authz/types.ts`): NO conoce
 * "equipos" ni jerarquías de gerente/vendedor, porque esas varían por
 * cliente (a veces es una tabla `team_members`, a veces una jerarquía de
 * `org_units`, a veces un claim plano). Este paquete tampoco las asume: la
 * app consumidora implementa `TeamResolver` sobre SU propio modelo.
 *
 * Ver README §"Decisiones y supuestos" para el razonamiento completo.
 */
export interface TeamResolver {
  /**
   * Debe devolver los `ownerId` de turnos que `subject` puede ver en tanto
   * gerente/supervisor de equipo — típicamente los ids de los vendedores a
   * su cargo, más el propio `subject.id`. Solo se invoca cuando
   * `resolveVisibilityScope()` ya determinó `scope === "team"` (permiso
   * `<resource>.view.team` presente) — nunca se llama especulativamente.
   */
  resolveManagedOwnerIds(subject: Subject): Promise<string[]>;
}

export interface VisibilityScopeResult {
  scope: VisibilityScope;
  /**
   * Lista de `ownerId` a los que restringir la consulta cuando
   * `scope === "team"`. `undefined` en cualquier otro scope: en "own" el
   * único id relevante es `subject.id` (no hace falta lista), en "all" no
   * hay restricción, y en "none" no debe llegar a consultarse nada.
   */
  ownerIds?: string[];
}

export interface ResolveVisibilityScopeOptions {
  /** Prefijo de permiso de negocio, ej. "scheduling.appointments". Se
   * evalúan `${prefix}.view.all`, `${prefix}.view.team` y
   * `${prefix}.view.own`, de mayor a menor privilegio — ver README. */
  permissionPrefix: string;
  teamResolver?: TeamResolver;
}
