-- schema.sql
-- DDL de referencia para @modulos/integrations-webhooks. Copiar a
-- supabase/migrations/ del proyecto consumidor (ver sql/README.md) —
-- este paquete NUNCA ejecuta migraciones por sí mismo.
--
-- Convención de tenant: todas las tablas usan una columna `tenant_id uuid`
-- genérica. Cada proyecto consumidor decide qué representa un "tenant"
-- (una fila de `organizations`, de `clients`, etc.) — este paquete no
-- asume esa jerarquía, igual que security-core no asume entidades propias
-- de la app. Ajustar el nombre/tipo de la columna y su FK real si difiere.

create schema if not exists integrations;

-- ============================================================
-- api_keys
-- ============================================================
create table if not exists integrations.api_keys (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  name text not null,
  key_prefix text not null unique,
  -- SHA-256 hex del secreto completo. NUNCA una columna de secreto en texto
  -- plano acá — ver src/api-keys/hashing.ts.
  key_hash text not null,
  scopes text[] not null,
  rate_limit_per_minute integer,
  status text not null default 'active' check (status in ('active', 'revoked')),
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  last_used_at timestamptz,
  created_by uuid not null,
  -- Ninguna key sin scopes: mismo guardarropa que generateApiKey() en TS,
  -- reforzado acá como segunda capa de defensa en profundidad.
  constraint api_keys_scopes_not_empty check (array_length(scopes, 1) > 0)
);

create index if not exists api_keys_tenant_id_idx on integrations.api_keys (tenant_id);
create index if not exists api_keys_status_idx on integrations.api_keys (status);

-- ============================================================
-- webhook_sources (webhooks ENTRANTES: cliente -> nosotros)
-- ============================================================
create table if not exists integrations.webhook_sources (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  name text not null,
  -- Texto plano en runtime (se necesita para recomputar HMAC en cada
  -- verificación) -> cifrar at-rest con pgsodium/Vault, NUNCA hashear (a
  -- diferencia de api_keys.key_hash). Ver README, "Decisiones y supuestos".
  secret text not null,
  tolerance_seconds integer not null default 300,
  created_at timestamptz not null default now()
);

create index if not exists webhook_sources_tenant_id_idx on integrations.webhook_sources (tenant_id);

-- Dedupe anti-replay para webhooks entrantes (ver src/webhooks-in/replay-store.ts).
-- TTL vía `expires_at` + un job de limpieza periódico (o `pg_cron`).
create table if not exists integrations.replay_nonces (
  source_id uuid not null references integrations.webhook_sources (id) on delete cascade,
  event_id text not null,
  seen_at timestamptz not null default now(),
  expires_at timestamptz not null,
  primary key (source_id, event_id)
);

create index if not exists replay_nonces_expires_at_idx on integrations.replay_nonces (expires_at);

-- ============================================================
-- webhook_endpoints (webhooks SALIENTES: nosotros -> cliente)
-- ============================================================
create table if not exists integrations.webhook_endpoints (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  url text not null,
  -- Igual que webhook_sources.secret: texto plano at-rest, cifrado a nivel
  -- de aplicación/Vault, nunca hasheado (se necesita para firmar cada envío).
  secret text not null,
  event_types text[] not null,
  status text not null default 'active' check (status in ('active', 'paused', 'revoked')),
  created_at timestamptz not null default now()
);

create index if not exists webhook_endpoints_tenant_id_idx on integrations.webhook_endpoints (tenant_id);

create table if not exists integrations.webhook_deliveries (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references integrations.webhook_endpoints (id) on delete cascade,
  event_id text not null,
  attempt integer not null default 1,
  status text not null check (status in ('pending', 'succeeded', 'failed', 'exhausted')),
  http_status integer,
  next_retry_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists webhook_deliveries_subscription_id_idx
  on integrations.webhook_deliveries (subscription_id);
create index if not exists webhook_deliveries_next_retry_at_idx
  on integrations.webhook_deliveries (next_retry_at)
  where status = 'failed';

-- ============================================================
-- RLS: deny-by-default en las cinco tablas
-- ============================================================
-- Ninguna de estas tablas está pensada para ser leída/escrita directamente
-- por un cliente vía PostgREST (browser). Toda API key, secreto de webhook
-- y registro de entrega se gestiona desde el servidor (Server Actions /
-- Route Handlers protegidos, usando el cliente admin de service_role) —
-- mismo criterio que audit.logs en @modulos/security-core. Por eso NO se
-- definen policies de INSERT/UPDATE/DELETE para "authenticated"/"anon":
-- el deny-by-default de Postgres con RLS habilitada y cero policies ya
-- bloquea todo acceso salvo service_role (que ignora RLS).

alter table integrations.api_keys enable row level security;
alter table integrations.webhook_sources enable row level security;
alter table integrations.replay_nonces enable row level security;
alter table integrations.webhook_endpoints enable row level security;
alter table integrations.webhook_deliveries enable row level security;

revoke all on
  integrations.api_keys,
  integrations.webhook_sources,
  integrations.replay_nonces,
  integrations.webhook_endpoints,
  integrations.webhook_deliveries
from authenticated, anon;

-- Si tu app SÍ necesita que un usuario final (ej. un admin de cuenta) liste
-- sus propias API keys/webhooks desde el cliente, agregá una policy de
-- SELECT explícita scopeada a `tenant_id` (nunca de INSERT/UPDATE con el
-- secreto/hash incluido) — ejemplo comentado:
--
-- create policy "api_keys_select_own_tenant" on integrations.api_keys
--   for select
--   using (tenant_id = (select public.current_tenant_id()));
--
-- `current_tenant_id()` es un helper propio de tu proyecto (no lo provee
-- este paquete): resolvé el tenant del usuario autenticado del modo que ya
-- uses para el resto de tus policies RLS.
