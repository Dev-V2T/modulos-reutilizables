import type { Subject } from "@modulos/security-core/authz";
import type { DuplicateVisibilityScope } from "../types.js";

/**
 * Resolutor de "a qué `ownerUserId` gerencia este subject", igual contrato
 * que `TeamResolver` en `@modulos/scheduling/visibility` — costura
 * inyectable, no un esquema que este paquete imponga (ver README, decisión
 * 3: `security-core` es agnóstico de negocio, no conoce jerarquías de
 * equipo).
 */
export interface TeamResolver {
  resolveManagedOwnerIds(subject: Subject): Promise<string[]>;
}

export interface ResolveDuplicateScopeOptions {
  /** Prefijo de permiso, ej. "deduplication.contacts". `resolveDuplicateScanScope()`
   * evalúa `${permissionPrefix}.view.own` / `.view.team` / `.view.all`. */
  permissionPrefix: string;
  teamResolver?: TeamResolver;
}

export type DuplicateScopeResult =
  | { scope: "all" }
  | { scope: "team"; ownerIds: string[] }
  | { scope: "own" }
  | { scope: "none" };

export type { DuplicateVisibilityScope };
