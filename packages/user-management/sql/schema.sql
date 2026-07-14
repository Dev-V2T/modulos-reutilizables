-- schema.sql
-- Esquema de referencia para @modulos/user-management. NO se ejecuta desde
-- el paquete npm (ver sql/README.md). Copiar a supabase/migrations/ del
-- proyecto consumidor, con el nombre de tabla/columna ya ajustado a
-- convenciones propias si difieren.
--
-- Todas las tablas viven en el schema `user_management` (no `public`), para
-- que sea evidente en cualquier introspección qué tablas pertenecen a este
-- paquete vs. al dominio propio de la app consumidora.

create schema if not exists user_management;

-- ---------------------------------------------------------------- roles --
-- Vocabulario de roles y su mapeo a permisos (ActionRef de security-core).
-- Fuente de verdad real para el Custom Access Token Hook (ver
-- claims-hook.sql) — el objeto DEFAULT_ORG_ROLE_PERMISSIONS en
-- src/roles.ts es solo un espejo de referencia para tests/seed, NO se lee
-- en runtime desde TypeScript.
create table if not exists user_management.role_permissions (
  role text not null,
  permission text not null,
  primary key (role, permission)
);

-- --------------------------------------------------------- organizations --
create table if not exists user_management.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 200),
  slug text not null unique check (slug ~ '^[a-z0-9-]+$'),
  parent_organization_id uuid references user_management.organizations(id),
  created_at timestamptz not null default now(),
  archived_at timestamptz,
  -- Defensa mínima a nivel fila: nunca su propio padre. NO alcanza para
  -- prevenir ciclos más largos (a->b->a) — eso se valida en la capa de
  -- aplicación (hierarchy/org-tree.ts#assertNoCycle) antes de cada UPDATE
  -- que cambia parent_organization_id. Ver README §"Decisiones y supuestos"
  -- sobre por qué no se implementó acá un trigger recursivo: el volumen
  -- esperado de escrituras de jerarquía es bajo (altas/reorganizaciones
  -- administrativas, no tráfico de usuario final) y la verificación en TS
  -- ya es la que corre siempre (authedAction no tiene forma de "saltarse"
  -- moveOrganization()); un trigger sería una segunda defensa razonable a
  -- futuro, no indispensable en v1.
  constraint organizations_not_self_parent check (id <> parent_organization_id)
);

create index if not exists organizations_parent_idx
  on user_management.organizations (parent_organization_id);

-- ---------------------------------------------------------------- teams --
create table if not exists user_management.teams (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references user_management.organizations(id),
  parent_team_id uuid references user_management.teams(id),
  name text not null check (char_length(name) between 1 and 200),
  created_at timestamptz not null default now(),
  archived_at timestamptz,
  constraint teams_not_self_parent check (id <> parent_team_id)
);

create index if not exists teams_organization_idx on user_management.teams (organization_id);
create index if not exists teams_parent_idx on user_management.teams (parent_team_id);

-- ---------------------------------------------------- organization members --
create table if not exists user_management.organization_memberships (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references user_management.organizations(id),
  user_id uuid not null references auth.users(id),
  role text not null,
  status text not null default 'active' check (status in ('active', 'suspended')),
  joined_at timestamptz not null default now(),
  unique (organization_id, user_id)
);

create index if not exists org_memberships_user_idx
  on user_management.organization_memberships (user_id);

-- Invariante "al menos un owner activo por organización": NO expresable
-- como CHECK constraint declarativo (requiere agregación sobre otras
-- filas). Se aplica en la capa de aplicación
-- (membership/rules.ts#assertNotLastOwner) antes de cada
-- remove/degradación/transferencia. Si tu proyecto necesita la invariante
-- también a nivel SQL (ej. contra escrituras directas que no pasen por
-- este paquete), agregá un trigger `BEFORE UPDATE OR DELETE` que cuente
-- owners activos restantes.

-- ------------------------------------------------------------ team members --
create table if not exists user_management.team_memberships (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references user_management.teams(id),
  user_id uuid not null references auth.users(id),
  role text not null default 'member',
  joined_at timestamptz not null default now(),
  unique (team_id, user_id)
);

create index if not exists team_memberships_user_idx
  on user_management.team_memberships (user_id);

-- ------------------------------------------------------------ invitations --
create table if not exists user_management.invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references user_management.organizations(id),
  team_id uuid references user_management.teams(id),
  email text not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role text not null default 'member',
  invited_by_user_id uuid not null references auth.users(id),
  -- SOLO el hash. El token en claro nunca toca la base de datos — ver
  -- src/invitations/token.ts.
  token_hash text not null,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'revoked', 'expired')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  accepted_by_user_id uuid references auth.users(id)
);

create index if not exists invitations_org_email_pending_idx
  on user_management.invitations (organization_id, email)
  where status = 'pending';

create unique index if not exists invitations_token_hash_idx
  on user_management.invitations (token_hash);

-- ---------------------------------------------------------------- RLS on --
-- Habilitado acá; las policies concretas viven en rls-policies.sql (se
-- separan porque las policies típicamente necesitan iterar/ajustarse más
-- seguido que el DDL de las tablas).
alter table user_management.organizations enable row level security;
alter table user_management.teams enable row level security;
alter table user_management.organization_memberships enable row level security;
alter table user_management.team_memberships enable row level security;
alter table user_management.invitations enable row level security;
