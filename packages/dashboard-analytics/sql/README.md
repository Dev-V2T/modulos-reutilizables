# SQL de referencia — `dashboard-analytics`

Estos archivos **no se ejecutan desde el paquete npm** (mismo criterio que
`security-core/sql/` y `user-management/sql/`). Son el complemento de datos
sugerido para que `KpiDataProvider`/`subscribeToKpiRefresh()` tengan algo
concreto contra qué implementarse — no una migración obligatoria.

## Cómo usarlos

1. Copiá `schema.sql` y `rls-policies.sql` a `supabase/migrations/` de tu
   proyecto, con timestamps apropiados, en ese orden.
2. Ajustá `kpi_daily_rollup` a tu propio modelo de negocio: los nombres de
   columnas de aquí (`subject_id`, `team_id`, `organization_id`, `kpi_id`,
   `period_start`, `value`) son un ejemplo razonable, no un contrato fijo —
   lo único que este paquete asume es la FORMA del resultado que devuelve tu
   `KpiDataProvider` (`{ value, previousValue? }`), nunca el esquema SQL
   real detrás.
3. Poblá `kpi_daily_rollup` desde tus tablas de negocio reales (`orders`,
   `deals`, etc. — fuera del alcance de este paquete) vía una vista
   materializada o un job programado (`pg_cron`, un Edge Function con
   trigger, o el scheduler externo de tu elección) que haga `UPSERT` de una
   fila por `(kpi_id, subject_id, period_start)`.
4. Cada vez que ese job termine de refrescar un `scope_key` (un usuario, un
   equipo), insertá una fila en `kpi_refresh_events` para ese `scope_key` —
   es la señal que `subscribeToKpiRefresh()` (`src/realtime/subscribe.ts`)
   escucha del lado del cliente.
5. Agregá `kpi_refresh_events` a la publicación de Realtime:
   `alter publication supabase_realtime add table dashboard_analytics.kpi_refresh_events;`
   — sin esto, Realtime nunca entrega el evento aunque la fila se inserte.

## Qué hace cada archivo

- **`schema.sql`**: `kpi_daily_rollup` (rollup de ejemplo, 1 fila por KPI +
  subject + día) y `kpi_refresh_events` (tabla liviana de notificación, ver
  `src/realtime/subscribe.ts` para el razonamiento de por qué NO se escucha
  directamente sobre el rollup). Ambas en el schema `dashboard_analytics`.
- **`rls-policies.sql`**: políticas de ejemplo para "own" (fila propia),
  "team" (mismo equipo, vía `user_management.team_memberships` SI ese
  paquete está instalado — documentado como integración opcional, no como
  dependencia dura) y "org". Aplican tanto a `kpi_daily_rollup` como a
  `kpi_refresh_events` con el mismo criterio de scope.
