-- rls-helpers.sql
-- Funciones genéricas para usar en policies RLS de Postgres/Supabase.
-- Copiar a supabase/migrations/ del proyecto consumidor y adaptar los
-- nombres de claim si tu Custom Access Token Hook usa otros nombres.

-- auth_user_id(): azúcar sintáctica sobre auth.uid(), para no acoplar cada
-- policy directamente a la función interna de Supabase.
create or replace function public.auth_user_id()
returns uuid
language sql
stable
as $$
  select auth.uid();
$$;

-- has_permission(perm text): true si el permiso está presente en el claim
-- "app_permissions" del JWT (poblado por el Custom Access Token Hook de
-- Supabase). Debe coincidir 1:1 con el ActionRef usado en TypeScript
-- (src/authz/types.ts) para que la doble verificación (TS + RLS) evalúe
-- exactamente lo mismo en ambas capas.
create or replace function public.has_permission(perm text)
returns boolean
language sql
stable
as $$
  select coalesce(
    (auth.jwt() -> 'app_metadata' -> 'app_permissions')::jsonb ? perm,
    false
  );
$$;

-- has_role(role_name text): equivalente para el claim "app_roles", cuando
-- una policy necesita chequear rol en vez de permiso granular.
create or replace function public.has_role(role_name text)
returns boolean
language sql
stable
as $$
  select coalesce(
    (auth.jwt() -> 'app_metadata' -> 'app_roles')::jsonb ? role_name,
    false
  );
$$;
