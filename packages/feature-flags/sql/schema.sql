-- Esquema de referencia — @modulos/feature-flags
-- No se ejecuta automáticamente desde el paquete npm. Copiar a
-- supabase/migrations/ del proyecto consumidor y adaptar nombres/tipos
-- (ej. tenant_id) a su modelo real. Ver sql/README.md.

create table if not exists feature_flag_definitions (
  key text primary key,
  kind text not null check (kind in ('release', 'ops', 'permission', 'experiment')),
  description text not null,
  default_value jsonb not null,
  -- Kill switch GLOBAL: false fuerza default_value para TODOS los tenants,
  -- sin importar overrides existentes. Ver evaluator.ts, resolveFlagValue().
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id)
);

create table if not exists feature_flag_overrides (
  flag_key text not null references feature_flag_definitions (key) on delete cascade,
  -- Ajustar el tipo/referencia real de tenant_id al modelo de clientes del
  -- proyecto consumidor (ej. references public.tenants(id)).
  tenant_id uuid not null,
  value jsonb not null,
  -- Kill switch de ESTE tenant puntual. Ver evaluator.ts.
  enabled boolean not null default true,
  -- Motivo obligatorio de la escritura — auditabilidad explícita en la
  -- fila misma, no solo inferible del AuditSink de security-core. Ver
  -- README principal, "Decisiones y supuestos" §5.
  reason text not null check (char_length(reason) >= 10),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid not null references auth.users (id),
  primary key (flag_key, tenant_id)
);

create index if not exists idx_feature_flag_overrides_tenant on feature_flag_overrides (tenant_id);
