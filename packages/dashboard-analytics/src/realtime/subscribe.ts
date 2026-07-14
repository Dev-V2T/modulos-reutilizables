import type { SupabaseClient } from "@supabase/supabase-js";
import type { KpiScope } from "../types.js";
import { buildKpiRefreshChannelName, type KpiRefreshEvent } from "./channel.js";

export interface SubscribeToKpiRefreshArgs {
  kpiId: string;
  scope: Pick<KpiScope, "type" | "key">;
  onRefresh: (event: KpiRefreshEvent) => void;
  /** Default: `"kpi_refresh_events"` (ver `sql/schema.sql`). */
  table?: string;
  /** Default: `"dashboard_analytics"`. */
  schema?: string;
}

/**
 * Se suscribe a notificaciones de "este KPI, para este scope, tiene un
 * valor más nuevo" vía Postgres Changes de Supabase Realtime, sobre una
 * tabla de EVENTOS liviana (`kpi_refresh_events`) — nunca sobre las tablas
 * de negocio crudas ni sobre una vista materializada completa.
 *
 * Por qué esta forma y no streaming directo de las filas agregadas (ver
 * README §"Investigación previa" y "Decisiones y supuestos"):
 *   1. Una vista materializada se refresca en bloque (`REFRESH MATERIALIZED
 *      VIEW`), lo que dispara N eventos de cambio (uno por fila afectada) si
 *      se escuchara directamente sobre ella — con un rollup de "1 fila por
 *      vendedor por día" eso son fácilmente miles de eventos por refresh
 *      para un solo KPI. Escuchar sobre `kpi_refresh_events` (1 fila por
 *      KPI+scope refrescado, no por fila de negocio) reduce eso a un
 *      puñado de eventos, y el cliente vuelve a llamar a `computeKpi()`
 *      (que ya sabe leer cache/dataProvider) para obtener el valor nuevo,
 *      en vez de reconstruir el agregado en el cliente a partir de deltas.
 *   2. Requiere MUCHO menos superficie de RLS que exponer: la policy de
 *      `kpi_refresh_events` solo necesita decidir "¿puede este subject ENTERARSE
 *      de que ESTE scope_key cambió?", nunca "¿puede ver estos valores de
 *      negocio crudos?" (ver `sql/rls-policies.sql`).
 *
 * ADVERTENCIA DE SEGURIDAD (ver README): esto solo es seguro si `client` es
 * un cliente autenticado con el JWT del usuario (nunca el `service_role`) Y
 * la tabla tiene RLS habilitada y agregada a la publicación de Realtime
 * (`alter publication supabase_realtime add table ...`) — Realtime respeta
 * RLS solo bajo esas dos condiciones. Sin RLS correcta acá, un subject
 * podría recibir eventos de refresh de scopes ajenos (fuga de METADATA, no
 * de valores — pero de todos modos innecesaria).
 *
 * El wiring de Realtime en sí SÍ está implementado (es mecánico y no
 * requiere conocer el dominio de la app). Lo que este esqueleto NO puede
 * darte por adelantado es la parte de infraestructura de la app consumidora:
 * aplicar `sql/schema.sql`/`sql/rls-policies.sql`, agregar la tabla a la
 * publicación de Realtime, y disparar el `INSERT` en `kpi_refresh_events`
 * (ej. desde el mismo job que hace `REFRESH MATERIALIZED VIEW`) — ver
 * README §"Qué falta implementar".
 */
export function subscribeToKpiRefresh(client: SupabaseClient, args: SubscribeToKpiRefreshArgs): () => void {
  const channelName = buildKpiRefreshChannelName(args.kpiId, args.scope);
  const table = args.table ?? "kpi_refresh_events";
  const schema = args.schema ?? "dashboard_analytics";

  interface KpiRefreshEventRow {
    kpi_id: string;
    scope_type: KpiScope["type"];
    scope_key: string;
    refreshed_at: string;
  }

  const channel = client
    .channel(channelName)
    // Forma pública documentada de Supabase Realtime (`.on("postgres_changes", filter, callback)`).
    // El shape exacto de `payload.new` depende de la versión de `@supabase/supabase-js` instalada
    // por la app consumidora (peerDependency, no bundleada acá) — se tipa localmente contra
    // `KpiRefreshEventRow` (que refleja `sql/schema.sql`) en vez de importar el genérico interno
    // de la librería, para no acoplar este paquete a una versión puntual de sus tipos.
    .on("postgres_changes", { event: "INSERT", schema, table, filter: `scope_key=eq.${args.scope.key}` }, (payload) => {
      const row = payload.new as unknown as KpiRefreshEventRow;
      if (row.kpi_id !== args.kpiId) return;
      args.onRefresh({
        kpiId: row.kpi_id,
        scopeType: row.scope_type,
        scopeKey: row.scope_key,
        refreshedAt: row.refreshed_at,
      });
    })
    .subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}
