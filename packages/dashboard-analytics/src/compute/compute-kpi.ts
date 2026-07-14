import type { KpiRequest, KpiSubject, KpiValue, ScopeResolverDeps } from "../types.js";
import type { KpiRegistry } from "../registry/kpi-registry.js";
import type { KpiCache } from "../cache/kpi-cache.js";
import { buildKpiCacheKey, DEFAULT_KPI_TTL_SECONDS } from "../cache/kpi-cache.js";
import { resolveKpiScope } from "../scope/resolve-scope.js";
import { resolvePeriod, DEFAULT_TIME_ZONE } from "../period/resolve-period.js";
import { calcKpiComparison } from "./comparison.js";
import { DashboardAnalyticsError } from "../errors.js";

export interface ComputeKpiDeps {
  registry: KpiRegistry;
  scopeResolverDeps?: ScopeResolverDeps;
  cache?: KpiCache;
  timeZone?: string;
  /** Inyectable para tests, ver `resolvePeriod()`. */
  now?: () => Date;
}

/**
 * Orquestador central del paquete: resuelve QUÉ KPI, PARA QUIÉN (scope
 * autorizado, deny-by-default) y EN QUÉ VENTANA de tiempo, delega el número
 * real al `dataProvider` registrado, calcula tendencia y gestiona cache —
 * en ese orden. Es la única función que un endpoint (Server Action, Route
 * Handler, RSC) debería llamar directamente.
 *
 * Totalmente implementable sin ningún runtime de Next.js/Supabase porque el
 * único punto de I/O real (`KpiDefinition.dataProvider`) es inyectado por
 * quien registró el KPI — el mismo principio que `exportReport()` en
 * `@modulos/reports-export` (que tampoco toca una base de datos, recibe las
 * filas ya cargadas).
 *
 * Manejo de fallas del `dataProvider` ("stale-while-revalidate degradado",
 * ver README §"Decisiones y supuestos"): si hay una entrada de cache VENCIDA
 * disponible y el `dataProvider` lanza al intentar refrescar, se devuelve
 * esa entrada vencida con `stale: true` en vez de propagar el error — un
 * número desactualizado es preferible a un dashboard roto para una métrica
 * que por definición se refresca sola en el próximo ciclo. Si no hay NINGUNA
 * entrada previa (primer request, o cache no configurado), el error del
 * `dataProvider` SÍ se propaga (envuelto en `DashboardAnalyticsError`
 * "PROVIDER_ERROR") — no hay nada razonable que devolver en ese caso.
 */
export async function computeKpi<TFilters = Record<string, never>>(
  subject: KpiSubject,
  request: KpiRequest<TFilters>,
  deps: ComputeKpiDeps
): Promise<KpiValue> {
  const def = deps.registry.get(request.kpiId);
  if (!def) {
    throw new DashboardAnalyticsError("KPI_NOT_FOUND", `[dashboard-analytics] KPI desconocido: "${request.kpiId}".`);
  }

  const scope = await resolveKpiScope(subject, def, request.requestedScope, deps.scopeResolverDeps ?? {});

  const period = resolvePeriod(request.period ?? def.defaultPeriod, {
    timeZone: deps.timeZone ?? DEFAULT_TIME_ZONE,
    now: deps.now?.(),
    customRange: request.customPeriod,
  });

  const cacheKey = buildKpiCacheKey(def.id, scope, period);
  const cached = deps.cache ? await deps.cache.get(cacheKey) : undefined;
  const isFresh = cached !== undefined && cached.expiresAtMs > Date.now();
  if (isFresh) {
    return { ...cached.value, stale: false };
  }

  try {
    const raw = await def.dataProvider({ scope, period, filters: request.filters });
    const comparison = calcKpiComparison(raw.value, raw.previousValue);

    const value: KpiValue = {
      kpiId: def.id,
      value: raw.value,
      previousValue: raw.previousValue ?? null,
      deltaAbs: comparison.deltaAbs,
      deltaPct: comparison.deltaPct,
      trend: comparison.trend,
      unit: def.unit,
      currency: def.currency,
      scope,
      period,
      computedAt: new Date().toISOString(),
      stale: false,
    };

    if (deps.cache) {
      const ttlSeconds = def.refreshIntervalSeconds ?? DEFAULT_KPI_TTL_SECONDS;
      await deps.cache.set(cacheKey, { value, expiresAtMs: Date.now() + ttlSeconds * 1000 });
    }

    return value;
  } catch (e) {
    if (cached) {
      // Fallback degradado: hay una entrada vencida disponible, se sirve
      // marcada como stale en vez de romper el dashboard.
      return { ...cached.value, stale: true };
    }
    throw new DashboardAnalyticsError(
      "PROVIDER_ERROR",
      `[dashboard-analytics] el dataProvider de "${def.id}" falló y no hay valor previo en cache para degradar.`,
      e
    );
  }
}
