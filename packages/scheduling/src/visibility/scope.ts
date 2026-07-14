import type { Subject } from "@modulos/security-core/authz";
import { can } from "@modulos/security-core/authz";
import type { ResolveVisibilityScopeOptions, VisibilityScopeResult } from "./types.js";

/**
 * Implementación real (no un stub): es pura composición sobre `can()` de
 * `@modulos/security-core`, sin I/O propio salvo la llamada opcional a
 * `teamResolver.resolveManagedOwnerIds()` — suficientemente chica y central
 * al requisito de negocio ("un vendedor ve solo los suyos salvo permiso de
 * gerente") como para dejarla resuelta en el esqueleto.
 *
 * Evalúa de mayor a menor privilegio y se queda con el PRIMER tier que
 * matchea — nunca combina/expande scopes. `can()` ya es deny-by-default
 * (ver `policy-engine.ts` de security-core: sin el permiso en
 * `subject.permissions`, deny inmediato sin evaluar nada más), así que
 * ausencia total de los tres permisos cae en "none": ver ningún turno es el
 * default seguro, no "own" — un subject sin ningún permiso de agendamiento
 * no debería asumirse vendedor con turnos propios.
 */
export async function resolveVisibilityScope(
  subject: Subject,
  opts: ResolveVisibilityScopeOptions
): Promise<VisibilityScopeResult> {
  const { permissionPrefix, teamResolver } = opts;

  if (await can(subject, `${permissionPrefix}.view.all`, undefined)) {
    return { scope: "all" };
  }

  if (await can(subject, `${permissionPrefix}.view.team`, undefined)) {
    if (!teamResolver) {
      // Fail closed y ruidoso: un permiso de gerente sin TeamResolver
      // configurado es un bug de integración, no un caso a degradar
      // silenciosamente a "own" (eso ocultaría el error dejando ver menos
      // de lo que el permiso otorga, sin avisar) ni a "all" (mostraría más
      // de lo debido). Ver README, "Decisiones y supuestos".
      throw new Error(
        `resolveVisibilityScope: el subject tiene permiso "${permissionPrefix}.view.team" ` +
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
