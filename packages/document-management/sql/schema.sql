-- schema.sql
-- SQL de referencia, NO se ejecuta desde el paquete npm. Copiar/adaptar a
-- supabase/migrations/ del proyecto consumidor. Ver README §"Estructura de
-- datos" para el razonamiento (documento + versiones inmutables + ACL por
-- documento + alertas de renovación) y §"Decisiones y supuestos" para el
-- resto.

create schema if not exists document_management;

create table if not exists document_management.documents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null, -- creador/responsable; acceso total implícito (ver README, decisión 2)
  folder_id uuid, -- agrupación de UI ÚNICAMENTE — nunca consultado por RLS ni por la policy de acceso (ver README, decisión 1)
  title text not null,
  description text,
  category text,
  tags text[] not null default '{}',
  status text not null default 'draft',
  current_version_id uuid, -- fk agregada más abajo, después de crear document_versions
  expires_at timestamptz,
  renewal_offsets_days integer[] not null default '{30,15,1}',
  auto_archive_on_expiry boolean not null default false,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists documents_owner_id_idx on document_management.documents (owner_id);
create index if not exists documents_folder_id_idx on document_management.documents (folder_id);
create index if not exists documents_expires_at_idx on document_management.documents (expires_at)
  where expires_at is not null;

create table if not exists document_management.document_versions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references document_management.documents (id) on delete cascade,
  version_number integer not null,
  storage_path text not null, -- path en Supabase Storage, nunca el nombre de archivo crudo del cliente
  mime_type text not null,
  size_bytes bigint not null,
  checksum_sha256 text not null, -- calculado en servidor, ver src/storage/checksum.ts
  status text not null default 'active', -- active | superseded | deleted (soft, ver README decisión 5)
  change_note text,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  constraint document_versions_document_version_unique unique (document_id, version_number)
);

create index if not exists document_versions_document_id_idx
  on document_management.document_versions (document_id);

alter table document_management.documents
  add constraint documents_current_version_fk
  foreign key (current_version_id) references document_management.document_versions (id)
  on delete set null;

-- El corazón de "control de acceso por documento, no solo por carpeta":
-- cada fila otorga un permiso puntual a un principal sobre UN documento.
-- Siempre aditiva (ver README, decisión 3) — no hay columna de tipo "deny".
create table if not exists document_management.document_acl_entries (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references document_management.documents (id) on delete cascade,
  principal_type text not null check (principal_type in ('user', 'role', 'team')),
  principal_id text not null, -- user_id (uuid as text), nombre de rol, o team_id según principal_type
  permission text not null check (permission in ('view', 'edit', 'manage_acl', 'delete')),
  granted_by uuid not null,
  granted_at timestamptz not null default now(),
  expires_at timestamptz, -- vencimiento opcional del propio grant (ej. acceso temporal de un auditor)
  constraint document_acl_entries_unique unique (document_id, principal_type, principal_id, permission)
);

create index if not exists document_acl_entries_document_id_idx
  on document_management.document_acl_entries (document_id);
create index if not exists document_acl_entries_principal_idx
  on document_management.document_acl_entries (principal_type, principal_id);

create table if not exists document_management.renewal_alerts (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references document_management.documents (id) on delete cascade,
  offset_days integer not null,
  send_at timestamptz not null,
  channel text not null,
  status text not null default 'pending',
  template_id text not null
);

-- El cron/worker externo (ver src/alerts/alert-scheduler.ts) hace algo como:
--   select * from document_management.renewal_alerts
--   where status = 'pending' and send_at <= now()
--   order by send_at
--   for update skip locked
--   limit 100;
-- `for update skip locked` evita que dos workers en paralelo despachen la
-- misma alerta dos veces.
create index if not exists renewal_alerts_pending_send_at_idx
  on document_management.renewal_alerts (send_at)
  where status = 'pending';

-- Ejemplo de tabla de equipos que un TeamMembershipResolver real podría
-- consultar. Comentada: la forma exacta depende de cada proyecto (ver
-- README, "Decisiones y supuestos" — es una costura inyectable, no un
-- esquema que este paquete imponga).
-- create table if not exists document_management.team_members (
--   team_id uuid not null,
--   user_id uuid not null,
--   primary key (team_id, user_id)
-- );
