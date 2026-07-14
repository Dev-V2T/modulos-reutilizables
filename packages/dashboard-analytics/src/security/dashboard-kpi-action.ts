import "server-only";
import type { z } from "zod";
import {
  authedAction,
  AppError,
  type ActionDeps,
  type ActionRef,
  type ErrorCode,
} from "@modulos/security-core";

import type { KpiRegistry } from "../registry/kpi-registry.js";
import type { KpiCache } from "../cache/kpi-cache.js";
import type { KpiValue, PeriodPreset, ScopeResolverDeps } from "../types.js";
import { computeKpi } from "../compute/compute-kpi.js";
import { DashboardAnalyticsError, type DashboardAnalyticsErrorCode } from "../errors.js";
import { buildKpiRequestSchema } from "../request/kpi-request-schema.js";

/**
 * Mapea `DashboardAnalyticsErrorCode` (propio) al `ErrorCode` cerrado de
 * `@modulos/security-core` — mismo criterio y mismo nombre de función que
 * `toSecurityCoreErrorCode()` en `@modulos/reports-export/security/export-action.ts`.
 */
function toSecurityCoreErrorCode(code: DashboardAnalyticsErrorCode): ErrorCode {
  switch (code) {
    case "KPI_NOT_FOUND":
      return "NOT_FOUND";
    case "SCOPE_NOT_DEFINED":
    case "SCOPE_DENIED":
      // Deliberadamente el mismo ErrorCode para ambos: de cara al cliente,
      // "este KPI no tiene ese scope" y "no tenés permiso para ese scope"
      // deben verse igual (FORBIDDEN) — distinguirlos en el mensaje de
      // error expuesto podría filtrar qué scopes existen para un KPI a un
      // subject que no tiene ninguno de ellos. La distinción SÍ importa
      // para logs de servidor (`logServerError` ya recibe el error
      // original completo antes de esta traducción).
      return "FORBIDDEN";
    case "INVALID_PERIOD":
    case "INVALID_KPI_DEFINITION":
      return "VALIDATION_ERROR";
    case "MISSING_SCOPE_RESOLVER":
      // Error de configuración del lado del servidor (falta inyectar un
      // resolver), no algo que el cliente pueda corregir reintentando —
      // pero tampoco es información que debamos exponer en detalle.
      return "INTERNAL_ERROR";
    case "PROVIDER_ERROR":
      return "INTERNAL_ERROR";
    default: {
      const _exhaustive: never = code;
      return _exhaustive;
    }
  }
}

export interface CreateKpiQueryActionConfig<TFilters extends Record<string, unknown> = Record<string, never>> {
  /** `ActionRef` de `security-core` — el permiso GRUESO de "puede consultar
   * el dashboard de KPIs en absoluto". La autorización FINA (qué scope de
   * qué KPI puntual) la resuelve `resolveKpiScope()` dentro de `computeKpi()`,
   * como una segunda capa evaluada en el handler — no vía una `PolicyFn` de
   * `security-core` (ver README §"Decisiones y supuestos", punto sobre por
   * qué la autorización de scope vive acá y no en el registry de
   * `authz/`). */
  action: ActionRef;
  registry: KpiRegistry;
  kpiIds: readonly [string, ...string[]];
  allowedScopes?: readonly ["own" | "team" | "org", ...("own" | "team" | "org")[]];
  allowedPresets?: readonly [PeriodPreset, ...PeriodPreset[]];
  filtersSchema?: z.ZodType<TFilters>;
  scopeResolverDeps?: ScopeResolverDeps;
  cache?: KpiCache;
  timeZone?: string;
  requireMfa?: boolean;
  deps?: ActionDeps;
}

/**
 * Envuelve `computeKpi()` como Server Action autorizada de `security-core`:
 * Origin check -> `getUser()` -> Zod `.strict()` -> `can()` (permiso grueso)
 * -> `computeKpi()` (scope fino + período + dataProvider + cache) ->
 * auditoría no-bloqueante (metadata de FORMA del pedido, nunca el valor
 * numérico en sí — ver `auditMetadata` abajo) -> `Result<KpiValue>`.
 *
 * Totalmente implementado (no un stub): a diferencia de los services de
 * `@modulos/user-management`, acá no falta ningún I/O propio de este
 * paquete — el único I/O real (`dataProvider` por KPI,
 * `resolveTeamGroup`/`resolveOrgGroup`) ya se inyecta por diseño en
 * `config`, y es responsabilidad de la app consumidora proveerlo al armar
 * su `KpiRegistry`/`ScopeResolverDeps`, no de este wrapper.
 */
export function createKpiQueryAction<TFilters extends Record<string, unknown> = Record<string, never>>(
  config: CreateKpiQueryActionConfig<TFilters>
) {
  const schema = buildKpiRequestSchema<TFilters>(config.kpiIds, {
    allowedScopes: config.allowedScopes,
    allowedPresets: config.allowedPresets,
    filtersSchema: config.filtersSchema,
  });
  type Input = z.infer<typeof schema>;

  const action = authedAction<Input, undefined, KpiValue>(
    {
      action: config.action,
      schema,
      requireMfa: config.requireMfa,
      handler: async (input, _resource, subject) => {
        try {
          return await computeKpi(
            subject,
            {
              kpiId: input.kpiId,
              requestedScope: input.requestedScope,
              period: input.period,
              customPeriod: input.customPeriod,
              filters: input.filters as TFilters | undefined,
            },
            {
              registry: config.registry,
              scopeResolverDeps: config.scopeResolverDeps,
              cache: config.cache,
              timeZone: config.timeZone,
            }
          );
        } catch (e) {
          if (e instanceof DashboardAnalyticsError) {
            throw new AppError(toSecurityCoreErrorCode(e.code), e.message);
          }
          throw e;
        }
      },
      auditMetadata: (input, output) => ({
        kpiId: output.kpiId,
        scopeType: output.scope.type,
        scopeKey: output.scope.key,
        period: output.period.preset,
        requestedScope: input.requestedScope ?? null,
        // Nunca el valor numérico (`output.value`) en la auditoría: es dato
        // de negocio potencialmente sensible (montos de ventas), y la
        // auditoría de este paquete registra QUÉ se consultó, no CUÁNTO dio.
      }),
    },
    config.deps ?? {}
  );

  return (raw: unknown) => action(raw);
}
