-- rls-policies.sql
-- SQL de referencia, NO se ejecuta desde el paquete npm. Este es el LÍMITE
-- REAL de aislamiento por tenant (ver README, decisión 1, y la doctrina ya
-- documentada por @modulos/scheduling/@modulos/security-core: la validación
-- en TypeScript -- assertSameTenant()/assertAllSameTenant() -- es un gate de
-- aplicación que falla rápido y ruidoso; RLS es lo que de verdad impide que
-- una fila de un tenant sea visible/escribible desde el contexto de otro).
--
-- Asume un claim JWT `tenant_id` (uuid) en app_metadata, poblado por el
-- Custom Access Token Hook de Supabase del proyecto consumidor — este
-- paquete no lo define ni lo impone (no conoce cómo cada proyecto modela
-- "tenant": puede ser una organización, una concesionaria, un cliente de
-- Dev-V2T). Ajustar el nombre del claim si el proyecto ya usa otro.
--
-- También asume el claim `permissions` (text[]) de security-core, igual que
-- @modulos/scheduling, para las policies de visibilidad own/team/all sobre
-- match_candidates/duplicate_groups.

alter table dedup.match_candidates enable row level security;
alter table dedup.duplicate_groups enable row level security;
alter table dedup.duplicate_group_members enable row level security;
alter table dedup.merge_log enable row level security;

create or replace function dedup.jwt_tenant_id()
returns uuid
language sql
stable
as $$
  select nullif(auth.jwt() -> 'app_metadata' ->> 'tenant_id', '')::uuid;
$$;

create or replace function dedup.jwt_permissions()
returns text[]
language sql
stable
as $$
  select coalesce(
    (auth.jwt() -> 'app_metadata' ->> 'permissions')::jsonb,
    '[]'::jsonb
  )::text[];
$$;

-- Aislamiento de tenant: NINGUNA policy de este archivo omite la condición
-- `tenant_id = dedup.jwt_tenant_id()` — es la condición común a todas, con
-- la visibilidad own/team/all aplicada ADEMÁS de ese filtro, nunca en
-- reemplazo de él. Ver README, decisión 1: el aislamiento de tenant no es
-- "una policy más", es la condición que envuelve a todas las demás.

create policy "duplicate_groups_select_all" on dedup.duplicate_groups
  for select
  using (
    tenant_id = dedup.jwt_tenant_id()
    and 'deduplication.contacts.view.all' = any (dedup.jwt_permissions())
  );

create policy "duplicate_groups_select_own_or_team" on dedup.duplicate_groups
  for select
  using (
    tenant_id = dedup.jwt_tenant_id()
    and (
      'deduplication.contacts.view.own' = any (dedup.jwt_permissions())
      or 'deduplication.contacts.view.team' = any (dedup.jwt_permissions())
    )
    -- No se filtra acá por ownerUserId de los contactos involucrados: un
    -- grupo puede mezclar contactos de dos vendedores (ese es justamente el
    -- caso "duplicados entre vendedores"). La resolución fina de
    -- own vs. team ocurre en TypeScript (resolveDuplicateScanScope()) sobre
    -- la lista ya devuelta por esta policy — ver README §"Integración con
    -- @modulos/security-core" sobre por qué no se intenta reproducir esa
    -- lógica completa en SQL.
  );

-- Escritura de duplicate_groups (confirmar/descartar/marcar merged): pasa
-- siempre por createReviewGroupAction()/createMergeContactsAction() del lado
-- servidor (que ya re-verifican can() vía authedAction()); esta policy es la
-- red de seguridad de última línea.
create policy "duplicate_groups_write" on dedup.duplicate_groups
  for all
  using (tenant_id = dedup.jwt_tenant_id())
  with check (tenant_id = dedup.jwt_tenant_id());

create policy "match_candidates_select" on dedup.match_candidates
  for select
  using (tenant_id = dedup.jwt_tenant_id());

create policy "duplicate_group_members_select" on dedup.duplicate_group_members
  for select
  using (tenant_id = dedup.jwt_tenant_id());

-- match_candidates/duplicate_group_members son escritos únicamente por el
-- job de scan (worker/cron), que debe correr con `service_role` (bypassea
-- RLS) — nunca otorgar INSERT/UPDATE/DELETE de estas tablas al rol
-- "authenticated": un usuario final no calcula sus propios candidatos a
-- duplicado escribiendo directo a la tabla.
revoke insert, update, delete on dedup.match_candidates from authenticated, anon;
revoke insert, update, delete on dedup.duplicate_group_members from authenticated, anon;

-- merge_log es de solo lectura para cualquier rol de aplicación (incluso el
-- que ejecuta el merge escribe vía `service_role`/función de servidor, nunca
-- vía un INSERT directo del cliente) y NUNCA se actualiza/borra — es un log
-- de auditoría, no una tabla operativa.
create policy "merge_log_select" on dedup.merge_log
  for select
  using (tenant_id = dedup.jwt_tenant_id());

revoke insert, update, delete on dedup.merge_log from authenticated, anon;
