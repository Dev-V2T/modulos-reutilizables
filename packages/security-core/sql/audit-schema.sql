-- audit-schema.sql
-- Schema de auditoría append-only. Copiar a supabase/migrations/.

create schema if not exists audit;

create table if not exists audit.logs (
  id bigint generated always as identity primary key,
  actor_id uuid not null,
  action text not null,
  target_id uuid,
  occurred_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb
);

create index if not exists audit_logs_actor_id_idx on audit.logs (actor_id);
create index if not exists audit_logs_action_idx on audit.logs (action);
create index if not exists audit_logs_occurred_at_idx on audit.logs (occurred_at);

alter table audit.logs enable row level security;

-- Ningún rol de aplicación tiene INSERT/UPDATE/DELETE directo: la única
-- escritura permitida es vía la función SECURITY DEFINER de abajo. No se
-- define ninguna policy de escritura a propósito (deny by default).
revoke insert, update, delete on audit.logs from authenticated, anon;

-- Lectura: ajustar a quien deba poder auditar (ej. rol "admin"). Se deja
-- como ejemplo comentado porque depende del modelo de roles de cada
-- proyecto consumidor.
-- create policy "audit_logs_read_admin" on audit.logs
--   for select
--   using (public.has_role('admin'));

create or replace function audit.write_audit_log(
  p_actor_id uuid,
  p_action text,
  p_occurred_at timestamptz,
  p_target_id uuid default null,
  p_metadata jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = audit, public
as $$
begin
  insert into audit.logs (actor_id, action, target_id, occurred_at, metadata)
  values (p_actor_id, p_action, p_target_id, p_occurred_at, p_metadata);
end;
$$;

-- La función corre con los privilegios de su dueño (por convención, el rol
-- de migraciones), no con los del caller — por eso puede insertar en
-- audit.logs aunque el rol "authenticated" no tenga permiso directo de
-- INSERT.
--
-- IMPORTANTE (corregido tras auditoría adversarial — ver README, hallazgo
-- ALTA #2): esta función NO valida `p_actor_id = auth.uid()`, así que
-- otorgar EXECUTE al rol "authenticated" la publicaría automáticamente como
-- endpoint RPC de PostgREST invocable por cualquier cliente autenticado
-- (`supabase.rpc('write_audit_log', ...)` desde el browser), permitiendo
-- forjar entradas de auditoría con `p_actor_id`/`p_action`/`p_metadata`
-- arbitrarios — rompe la garantía de no-repudio del control. El único
-- escritor previsto es `createSupabaseAuditSink()`
-- (src/audit/supabase-audit-sink.ts), que usa `createAdminClient()`
-- (service_role, server-only, nunca expuesto al cliente). Por eso el
-- EXECUTE se otorga únicamente a "service_role", nunca a "authenticated"
-- ni "anon".
revoke all on function audit.write_audit_log from public;
grant execute on function audit.write_audit_log to service_role;

-- Se expone también como "write_audit_log" en el esquema "public" para que
-- el cliente supabase-js (que por defecto apunta a "public" al invocar
-- .rpc()) pueda invocarlo sin configuración adicional de schema:
create or replace function public.write_audit_log(
  p_actor_id uuid,
  p_action text,
  p_occurred_at timestamptz,
  p_target_id uuid default null,
  p_metadata jsonb default '{}'::jsonb
)
returns void
language sql
security definer
set search_path = audit, public
as $$
  select audit.write_audit_log(p_actor_id, p_action, p_occurred_at, p_target_id, p_metadata);
$$;

-- Mismo motivo que arriba: solo "service_role" puede invocar este RPC. Si
-- un proyecto consumidor necesita que el propio cliente autenticado escriba
-- auditoría directamente (sin pasar por el server action / admin client),
-- debe crear una función separada que fuerce `p_actor_id := auth.uid()` y
-- no acepte un `p_actor_id` arbitrario del caller.
revoke all on function public.write_audit_log from public;
grant execute on function public.write_audit_log to service_role;
