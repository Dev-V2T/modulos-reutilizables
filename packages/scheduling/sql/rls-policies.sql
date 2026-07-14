-- rls-policies.sql
-- SQL de referencia, NO se ejecuta desde el paquete npm. Este es el LÍMITE
-- REAL de visibilidad por fila (ver README, "doble autorización TypeScript +
-- SQL", mismo principio que documenta @modulos/security-core y @modulos/crud-kit):
-- `resolveVisibilityScope()` en TypeScript es un gate grueso/UX, RLS es lo
-- que de verdad decide qué fila puede leer/escribir cada rol de Postgres.
--
-- Asume:
--   - Un claim JWT `team_member_ids` (uuid[]) poblado por un Custom Access
--     Token Hook de Supabase con los owner_id que el usuario actual gerencia
--     (vacío/ausente si no es gerente de nadie) — la MISMA fuente que
--     debería usar la implementación real de `TeamResolver` del lado
--     TypeScript, para que ambas capas nunca puedan desincronizarse.
--   - Un claim JWT `permissions` (text[]) con los mismos strings que
--     `subject.permissions` de security-core (ej.
--     "scheduling.appointments.view.all").
-- Ajustar los nombres de claim a como los publique el proyecto consumidor.

alter table scheduling.appointments enable row level security;
alter table scheduling.appointment_instances enable row level security;
alter table scheduling.reminders enable row level security;

create or replace function scheduling.jwt_permissions()
returns text[]
language sql
stable
as $$
  select coalesce(
    (auth.jwt() -> 'app_metadata' ->> 'permissions')::jsonb,
    '[]'::jsonb
  )::text[];
$$;

create or replace function scheduling.jwt_team_member_ids()
returns uuid[]
language sql
stable
as $$
  select coalesce(
    array(select jsonb_array_elements_text(
      coalesce(auth.jwt() -> 'app_metadata' -> 'team_member_ids', '[]'::jsonb)
    )::uuid),
    '{}'::uuid[]
  );
$$;

create policy "appointments_select_own" on scheduling.appointments
  for select
  using (
    owner_id = auth.uid()
    and 'scheduling.appointments.view.own' = any (scheduling.jwt_permissions())
  );

create policy "appointments_select_team" on scheduling.appointments
  for select
  using (
    'scheduling.appointments.view.team' = any (scheduling.jwt_permissions())
    and owner_id = any (scheduling.jwt_team_member_ids() || auth.uid())
  );

create policy "appointments_select_all" on scheduling.appointments
  for select
  using ('scheduling.appointments.view.all' = any (scheduling.jwt_permissions()));

-- INSERT/UPDATE/DELETE: ejemplo mínimo (solo el propio dueño puede escribir
-- sus turnos; un gerente NO puede escribir turnos ajenos por defecto, solo
-- verlos — ajustar si el negocio real necesita "gerente reagenda por el
-- vendedor"). Igual que en security-core, escribir siempre pasa además por
-- `can()`/`authedAction()` del lado servidor: esta policy es la red de
-- seguridad de última línea, no el único control.
create policy "appointments_write_own" on scheduling.appointments
  for all
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

-- appointment_instances/reminders heredan visibilidad del appointment padre
-- vía un join a scheduling.appointments (que ya tiene sus propias policies).
create policy "appointment_instances_select_via_parent" on scheduling.appointment_instances
  for select
  using (
    exists (
      select 1 from scheduling.appointments a
      where a.id = appointment_instances.appointment_id
    )
  );

create policy "reminders_select_via_parent" on scheduling.reminders
  for select
  using (
    exists (
      select 1 from scheduling.appointments a
      where a.id = reminders.appointment_id
    )
  );

-- Escritura de reminders (marcar sent/failed) es responsabilidad del
-- worker/cron, que debe correr con `service_role` (bypassea RLS) — nunca
-- otorgar UPDATE de scheduling.reminders al rol "authenticated": un cliente
-- no tiene por qué poder marcar sus propios recordatorios como "sent" sin
-- haber recibido realmente el mensaje.
revoke insert, update, delete on scheduling.reminders from authenticated, anon;
