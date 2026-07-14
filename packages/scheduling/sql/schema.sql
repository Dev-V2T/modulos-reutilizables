-- schema.sql
-- SQL de referencia, NO se ejecuta desde el paquete npm. Copiar/adaptar a
-- supabase/migrations/ del proyecto consumidor. Ver README §"Estructura de
-- datos" para el razonamiento (schema híbrido evento base + regla de
-- recurrencia + instancias materializadas, siguiendo el patrón documentado
-- para RRULE/RFC 5545) y §"Decisiones y supuestos" para el resto.

create schema if not exists scheduling;

-- Requiere btree_gist para poder usar tipos escalares (uuid) dentro de un
-- EXCLUDE constraint junto a un rango (tsrange). Ver más abajo.
create extension if not exists btree_gist;

create table if not exists scheduling.appointments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null, -- vendedor/asesor dueño del turno (visibilidad "own")
  time_zone text not null,
  status text not null default 'scheduled',
  title text not null,
  description text,
  subject_ref uuid, -- cliente/contacto, si el proyecto lo modela así
  resource_ids uuid[] not null default '{}',
  recurrence_rule_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint appointments_range_valid check (ends_at > starts_at)
);

-- Límite REAL anti-doble-reserva (no el chequeo de TypeScript, que es solo
-- UX/fail-fast). Evita que dos filas del MISMO owner_id se solapen en el
-- tiempo, a nivel de base de datos, sin ventana de carrera (TOCTOU) posible
-- entre un SELECT de verificación y el INSERT/UPDATE posterior.
alter table scheduling.appointments
  add constraint appointments_no_overlap_per_owner
  exclude using gist (
    owner_id with =,
    tsrange(starts_at, ends_at) with &&
  )
  where (status not in ('cancelled'));

create index if not exists appointments_owner_id_idx on scheduling.appointments (owner_id);
create index if not exists appointments_starts_at_idx on scheduling.appointments (starts_at);

create table if not exists scheduling.recurrence_rules (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references scheduling.appointments (id) on delete cascade,
  rrule text not null, -- string RFC 5545, ej. "FREQ=WEEKLY;BYDAY=MO,WE"
  exception_dates timestamptz[] not null default '{}'
);

alter table scheduling.appointments
  add constraint appointments_recurrence_rule_fk
  foreign key (recurrence_rule_id) references scheduling.recurrence_rules (id) on delete set null;

-- Ocurrencias materializadas de una serie recurrente, dentro de una ventana
-- rodante (ej. próximos 90 días — la app consumidora decide y repuebla esta
-- tabla periódicamente, ver core/recurrence.ts). Permite mover/cancelar UNA
-- fecha puntual (is_override = true) sin tocar la regla base.
create table if not exists scheduling.appointment_instances (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references scheduling.appointments (id) on delete cascade,
  recurrence_rule_id uuid not null references scheduling.recurrence_rules (id) on delete cascade,
  status text not null default 'scheduled',
  is_override boolean not null default false,
  starts_at timestamptz not null,
  ends_at timestamptz not null
);

create index if not exists appointment_instances_appointment_id_idx
  on scheduling.appointment_instances (appointment_id);

create table if not exists scheduling.reminders (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references scheduling.appointments (id) on delete cascade,
  channel text not null,
  offset_minutes_before_start integer not null,
  send_at timestamptz not null,
  status text not null default 'pending',
  template_id text not null
);

-- El cron/worker externo (ver reminders/reminder-scheduler.ts) hace algo
-- como:
--   select * from scheduling.reminders
--   where status = 'pending' and send_at <= now()
--   order by send_at
--   for update skip locked
--   limit 100;
-- `for update skip locked` evita que dos workers en paralelo despachen el
-- mismo recordatorio dos veces — no está en el índice porque es parte del
-- query del worker, no del schema.
create index if not exists reminders_pending_send_at_idx
  on scheduling.reminders (send_at)
  where status = 'pending';

-- Ejemplo de tabla de equipos que un TeamResolver real podría consultar.
-- Comentada: la forma exacta depende de cada proyecto (ver README,
-- "Decisiones y supuestos" — TeamResolver es una costura inyectable, no un
-- esquema que este paquete imponga).
-- create table if not exists scheduling.team_members (
--   manager_id uuid not null,
--   member_id uuid not null,
--   primary key (manager_id, member_id)
-- );
