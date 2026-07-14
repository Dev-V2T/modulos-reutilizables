-- schema.sql
-- Esquema de referencia para @modulos/dashboard-analytics. NO se ejecuta
-- desde el paquete npm (ver sql/README.md). Copiar a supabase/migrations/
-- del proyecto consumidor y ajustar nombres/columnas a convenciones propias
-- si difieren — lo único que el paquete TypeScript asume es la FORMA del
-- resultado que arma tu KpiDataProvider a partir de estas tablas, nunca el
-- esquema SQL en sí.

create schema if not exists dashboard_analytics;

-- ------------------------------------------------------------- rollup --
-- Rollup de ejemplo: una fila por KPI + subject (vendedor) + día. Poblada
-- por un job programado (pg_cron / Edge Function con cron / scheduler
-- externo) a partir de las tablas de negocio reales (ordenes, deals, etc.
-- — fuera del alcance de este paquete). Un dataProvider típico hace
-- `sum(value)` sobre este rollup filtrando por `subject_id in (...)` (los
-- `KpiScope.subjectIds` ya resueltos) y `period_start between ...`.
--
-- Modelar como TABLA (no vista materializada directamente) permite
-- UPSERTear incrementalmente (solo el día en curso) en vez de recalcular
-- todo el historial en cada refresh — importante para "tiempo real": el
-- costo de refrescar debe ser proporcional a "cuánto cambió", no al
-- volumen histórico total.
create table if not exists dashboard_analytics.kpi_daily_rollup (
  kpi_id text not null,
  subject_id uuid not null,
  team_id uuid,
  organization_id uuid,
  period_start date not null,
  value numeric not null default 0,
  updated_at timestamptz not null default now(),
  primary key (kpi_id, subject_id, period_start)
);

create index if not exists kpi_daily_rollup_scope_idx
  on dashboard_analytics.kpi_daily_rollup (kpi_id, team_id, period_start);

create index if not exists kpi_daily_rollup_org_idx
  on dashboard_analytics.kpi_daily_rollup (kpi_id, organization_id, period_start);

alter table dashboard_analytics.kpi_daily_rollup enable row level security;

-- ----------------------------------------------------- refresh events --
-- Tabla de NOTIFICACIÓN liviana (1 fila por KPI+scope refrescado, no por
-- fila de negocio) — ver src/realtime/subscribe.ts para el razonamiento
-- completo de por qué Realtime escucha ACÁ y no sobre kpi_daily_rollup
-- directamente. El job de refresh debe insertar UNA fila acá por cada
-- scope_key afectado al terminar (ej. un INSERT por vendedor tocado, uno
-- por equipo cuyo agregado cambió, etc.) — nunca una fila por fila de
-- kpi_daily_rollup escrita.
create table if not exists dashboard_analytics.kpi_refresh_events (
  id bigint generated always as identity primary key,
  kpi_id text not null,
  scope_type text not null check (scope_type in ('own', 'team', 'org')),
  scope_key text not null,
  refreshed_at timestamptz not null default now()
);

create index if not exists kpi_refresh_events_scope_idx
  on dashboard_analytics.kpi_refresh_events (scope_key, refreshed_at desc);

alter table dashboard_analytics.kpi_refresh_events enable row level security;

-- Housekeeping sugerido (no incluido como cron acá): esta tabla es
-- append-only y de alta escritura relativa — conviene un job periódico que
-- borre filas con más de, ej., 7 días (`delete from ... where refreshed_at
-- < now() - interval '7 days'`), ya que solo importa para clientes
-- conectados en el momento del INSERT.
