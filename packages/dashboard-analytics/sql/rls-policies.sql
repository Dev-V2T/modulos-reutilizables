-- rls-policies.sql
-- Policies RLS de referencia para las tablas de schema.sql. NO se ejecuta
-- desde el paquete npm (ver sql/README.md).
--
-- Principio general (igual que security-core/user-management): RLS es la
-- frontera REAL de aislamiento a nivel de base de datos — la resolución de
-- scope en TypeScript (`resolveKpiScope()`) es la frontera de UX/mensajes
-- de error legibles y de lógica de negocio (qué permiso mapea a qué
-- scope), NO un reemplazo de RLS. Ver hallazgo de la investigación previa
-- en el README de este paquete: RLS filtra FILAS pero no protege
-- automáticamente resultados de AGREGACIÓN si alguien pudiera correr su
-- propio SQL arbitrario contra la tabla — acá eso no aplica directamente
-- porque el cliente nunca ejecuta SQL propio (siempre pasa por
-- `computeKpi()`/el dataProvider), pero SÍ aplica si en tu proyecto además
-- exponés esta tabla a un rol con acceso SQL directo (ej. un dashboard de
-- BI conectado directo a Postgres) — en ese caso, replicá esta misma RLS
-- para ese rol también, nunca asumas que "nadie más" va a leer la tabla.
--
-- Integración con @modulos/user-management (OPCIONAL, no obligatoria): las
-- funciones is_team_member/is_org_member de abajo asumen que existen las
-- tablas de user_management (team_memberships/organization_memberships).
-- Si tu proyecto no usa ese paquete, reemplazá esas dos funciones por el
-- equivalente de tu propio modelo de equipos/organizaciones.

create or replace function dashboard_analytics.is_team_member(p_team_id uuid)
returns boolean
language sql
stable
security definer
set search_path = user_management, public
as $$
  select exists (
    select 1
    from user_management.team_memberships tm
    where tm.team_id = p_team_id
      and tm.user_id = public.auth_user_id()
  );
$$;

create or replace function dashboard_analytics.is_org_member(p_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = user_management, public
as $$
  select exists (
    select 1
    from user_management.organization_memberships m
    where m.organization_id = p_organization_id
      and m.user_id = public.auth_user_id()
      and m.status = 'active'
  );
$$;

-- ------------------------------------------------------- kpi_daily_rollup
-- "own": el subject solo ve SU PROPIA fila.
create policy kpi_daily_rollup_select_own on dashboard_analytics.kpi_daily_rollup
  for select using (subject_id = public.auth_user_id());

-- "team": el subject ve filas de subjects de su mismo equipo. Nota: esto
-- NO alcanza por sí solo para reproducir el gate de "kpis.<x>.view.team" de
-- TypeScript — un miembro de equipo sin ese permiso específico no debería
-- poder ver el agregado de su equipo aunque RLS se lo permita a nivel de
-- fila; ese gate fino queda deliberadamente solo en TypeScript
-- (`resolveKpiScope()`), no duplicado acá, porque el permiso depende del
-- KPI puntual (`scopePermissions` es por-KPI), algo que esta policy no
-- puede expresar sin una tabla adicional de permisos por KPI en SQL. Ver
-- README §"Decisiones y supuestos" sobre esta asimetría deliberada.
create policy kpi_daily_rollup_select_team on dashboard_analytics.kpi_daily_rollup
  for select using (team_id is not null and dashboard_analytics.is_team_member(team_id));

-- "org": mismo criterio, a nivel organización.
create policy kpi_daily_rollup_select_org on dashboard_analytics.kpi_daily_rollup
  for select using (organization_id is not null and dashboard_analytics.is_org_member(organization_id));

-- Escritura: solo el rol de servicio (el job de refresh) escribe esta
-- tabla — ningún usuario final debe poder hacer INSERT/UPDATE/DELETE
-- directo. Al no crear policies de insert/update/delete para el rol
-- `authenticated`, quedan denegadas por default (RLS es deny-by-default
-- sin policy que matchee); el job de refresh debe correr con `service_role`
-- (que bypassea RLS) o con un rol dedicado con GRANT explícito.

-- --------------------------------------------------- kpi_refresh_events --
-- Mismo criterio de scope que kpi_daily_rollup, pero acá "team"/"org" se
-- resuelven contra scope_key (que ES el team_id/organization_id en texto,
-- ver src/realtime/channel.ts) en vez de una columna tipada — se hace un
-- cast explícito a uuid con manejo de error para no romper si scope_key no
-- es un uuid válido (ej. scope "own", donde scope_key es un user_id igual,
-- pero la policy de scope_type='own' ya lo cubre antes por el `or` de
-- policies con distinto scope_type).
create policy kpi_refresh_events_select_own on dashboard_analytics.kpi_refresh_events
  for select using (scope_type = 'own' and scope_key = public.auth_user_id()::text);

create policy kpi_refresh_events_select_team on dashboard_analytics.kpi_refresh_events
  for select using (
    scope_type = 'team'
    and scope_key ~ '^[0-9a-f-]{36}$'
    and dashboard_analytics.is_team_member(scope_key::uuid)
  );

create policy kpi_refresh_events_select_org on dashboard_analytics.kpi_refresh_events
  for select using (
    scope_type = 'org'
    and scope_key ~ '^[0-9a-f-]{36}$'
    and dashboard_analytics.is_org_member(scope_key::uuid)
  );
