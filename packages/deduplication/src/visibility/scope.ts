import type { Subject } from "@modulos/security-core/authz";
import { can } from "@modulos/security-core/authz";
import type { DuplicateScopeResult, ResolveDuplicateScopeOptions } from "./types.js";

/**
 * Implementación real (no un stub) — mismo criterio y misma forma que
 * `resolveVisibilityScope()` de `@modulos/scheduling/visibility`: es pura
 * composición sobre `can()` de `@modulos/security-core`, sin I/O propio
 * salvo la llamada opcional a `teamResolver.resolveManagedOwnerIds()`.
 *
 * Responde directamente al requisito "duplicados entre vendedores": un
 * vendedor con solo `.view.own` únicamente ve/recibe sugerencias de
 * duplicados DENTRO de su propia cartera (dos contactos que él mismo
 * cargó dos veces); un gerente con `.view.team` recibe además sugerencias
 * que cruzan contactos de dos vendedores de su equipo (el caso "el
 * vendedor A y el vendedor B cargaron al mismo cliente por separado"); un
 * admin con `.view.all` ve cualquier sugerencia del tenant. Ningún tier
 * cruza `tenantId` — esto es ortogonal y adicional al aislamiento de tenant
 * de `core/tenant-guard.ts`, no un sustituto de él.
 *
 * Evalúa de mayor a menor privilegio y se queda con el PRIMER tier que
 * matchea. `can()` ya es deny-by-default, así que ausencia total de los tres
 * permisos cae en `"none"` — ver decisión 2 en el README (idéntica a la que
 * ya documenta `@modulos/scheduling`).
 */
export async function resolveDuplicateScanScope(
  subject: Subject,
  opts: ResolveDuplicateScopeOptions
): Promise<DuplicateScopeResult> {
  const { permissionPrefix, teamResolver } = opts;

  if (await can(subject, `${permissionPrefix}.view.all`, undefined)) {
    return { scope: "all" };
  }

  if (await can(subject, `${permissionPrefix}.view.team`, undefined)) {
    if (!teamResolver) {
      // Fail closed y ruidoso, mismo razonamiento que `@modulos/scheduling`:
      // degradar silenciosamente a "own" ocultaría el error mostrando MENOS
      // de lo que el permiso otorga; degradar a "all" mostraría MÁS de lo
      // debido. Se prefiere fallar ruidosamente.
      throw new Error(
        `resolveDuplicateScanScope: el subject tiene permiso "${permissionPrefix}.view.team" ` +
          "pero no se proveyó un TeamResolver — configuración incompleta del módulo consumidor."
      );
    }
    const ownerIds = await teamResolver.resolveManagedOwnerIds(subject);
    return { scope: "team", ownerIds };
  }

  if (await can(subject, `${permissionPrefix}.view.own`, undefined)) {
    return { scope: "own" };
  }

  return { scope: "none" };
}
