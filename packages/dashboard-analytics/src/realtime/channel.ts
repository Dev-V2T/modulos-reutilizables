import type { KpiScope, KpiScopeType } from "../types.js";

/**
 * Nombre determinístico de canal de Realtime para "este KPI, para este
 * scope ya resuelto". Pura — no abre ninguna conexión. Usada tanto por
 * `subscribeToKpiRefresh()` (cliente) como por lo que dispare el evento del
 * lado de Postgres (ver `sql/schema.sql`, columna `scope_key`), para que
 * ambos lados coincidan sin necesidad de coordinarse en runtime.
 *
 * Formato: `kpi-refresh:<kpiId>:<scopeType>:<scopeKey>`. Incluir `scopeType`
 * además de `scopeKey` evita colisiones si, por lo que sea, un `teamId` y un
 * `organizationId` compartieran el mismo string en algún proyecto.
 */
export function buildKpiRefreshChannelName(kpiId: string, scope: Pick<KpiScope, "type" | "key">): string {
  return `kpi-refresh:${kpiId}:${scope.type}:${scope.key}`;
}

export interface KpiRefreshEvent {
  kpiId: string;
  scopeType: KpiScopeType;
  scopeKey: string;
  refreshedAt: string;
}
