import type { KpiDefinition, KpiScope, KpiScopeType, KpiSubject, ScopeResolverDeps } from "../types.js";
import { DashboardAnalyticsError } from "../errors.js";

/** Orden de amplitud, de más ancho a más angosto. Usado para elegir el
 * default cuando la request no pide un scope explícito (ver README §"Qué
 * scope ve un subject por defecto"). `"custom"` queda fuera a propósito: no
 * es un nivel que se elija "por default", solo se llega a él construyendo un
 * `KpiScope` manualmente (ver más abajo). */
const SCOPE_WIDTH_ORDER: readonly KpiScopeType[] = ["org", "team", "own"];

/**
 * Puerta de autorización de VISIBILIDAD, deny-by-default — el corazón de
 * este paquete ("mismo dashboard, distinta data según permisos"). Es
 * PURA salvo por los dos callbacks opcionales de `deps` (team/org), que la
 * app consumidora provee (ej. respaldados por `@modulos/user-management`).
 *
 * Reglas:
 *   1. Si el KPI no define ese nivel en `scopePermissions`, no existe para
 *      nadie -> `SCOPE_NOT_DEFINED` (nunca `SCOPE_DENIED`: son señales
 *      distintas — una es "este KPI no tiene ese concepto", la otra es "vos
 *      no tenés permiso para ese concepto que sí existe").
 *   2. Si el subject no tiene el permiso mapeado a ese nivel ->
 *      `SCOPE_DENIED`. Esto aplica IGUAL a `"own"`: ver esos números
 *      también requiere un permiso explícito, nunca se asume gratis por el
 *      solo hecho de estar autenticado.
 *   3. Sin `requestedScope`, se elige el nivel MÁS ANCHO que el subject
 *      tenga permitido (org > team > own) — un gerente sin preferencia
 *      explícita ve su equipo, no solo sus propios números.
 *   4. Si ningún nivel está permitido, `SCOPE_DENIED` (nunca se cae a un
 *      scope vacío/"sin datos": la ausencia total de permiso es un error
 *      explícito, no un 0 silencioso).
 */
export async function resolveKpiScope(
  subject: KpiSubject,
  def: KpiDefinition<unknown>,
  requestedScope: KpiScopeType | undefined,
  deps: ScopeResolverDeps = {}
): Promise<KpiScope> {
  const target = requestedScope ?? pickWidestAllowedScope(subject, def);

  if (target === "custom") {
    // "custom" nunca se resuelve acá: es un escape hatch para que la app
    // consumidora construya un KpiScope directamente (ya habiendo hecho su
    // propia verificación de autorización) cuando "own/team/org" no alcanzan
    // para modelar el caso (ej. "las cuentas que ESTE key-account-manager
    // tiene asignadas", que no es ni un usuario ni un equipo). Ver README.
    throw new DashboardAnalyticsError(
      "SCOPE_DENIED",
      '[dashboard-analytics] el scope "custom" no se resuelve automáticamente. ' +
        "Construí el KpiScope vos mismo (ya autorizado) y llamá a computeKpiWithScope() " +
        "en vez de dejar que requestedScope elija por vos."
    );
  }

  const permission = def.scopePermissions[target];
  if (!permission) {
    throw new DashboardAnalyticsError(
      "SCOPE_NOT_DEFINED",
      `[dashboard-analytics] el KPI "${def.id}" no define un scope "${target}".`
    );
  }
  if (!subject.permissions.includes(permission)) {
    throw new DashboardAnalyticsError(
      "SCOPE_DENIED",
      `[dashboard-analytics] falta el permiso "${permission}" para ver "${def.id}" en scope "${target}".`
    );
  }

  switch (target) {
    case "own":
      return { type: "own", subjectIds: [subject.id], key: subject.id };
    case "team": {
      if (!deps.resolveTeamGroup) {
        throw new DashboardAnalyticsError(
          "MISSING_SCOPE_RESOLVER",
          '[dashboard-analytics] falta scopeResolverDeps.resolveTeamGroup para resolver scope "team". ' +
            "Proveelo (ej. respaldado por @modulos/user-management#resolveTeamMembers)."
        );
      }
      const group = await deps.resolveTeamGroup(subject);
      return { type: "team", subjectIds: group.memberIds, key: group.key };
    }
    case "org": {
      if (!deps.resolveOrgGroup) {
        throw new DashboardAnalyticsError(
          "MISSING_SCOPE_RESOLVER",
          '[dashboard-analytics] falta scopeResolverDeps.resolveOrgGroup para resolver scope "org". ' +
            "Proveelo (ej. respaldado por @modulos/user-management#resolveOrgMembers)."
        );
      }
      const group = await deps.resolveOrgGroup(subject);
      return { type: "org", subjectIds: group.memberIds, key: group.key };
    }
  }
}

function pickWidestAllowedScope(subject: KpiSubject, def: KpiDefinition<unknown>): KpiScopeType {
  for (const scopeType of SCOPE_WIDTH_ORDER) {
    const permission = def.scopePermissions[scopeType];
    if (permission && subject.permissions.includes(permission)) {
      return scopeType;
    }
  }
  // Ninguno permitido: se devuelve "own" igual, para que el mensaje de error
  // de SCOPE_NOT_DEFINED/SCOPE_DENIED sea el más informativo posible (si
  // "own" tampoco está definido, el subject se entera de eso primero).
  return "own";
}
