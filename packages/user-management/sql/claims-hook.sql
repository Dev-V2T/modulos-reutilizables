-- claims-hook.sql
-- Ejemplo de Custom Access Token Hook de Supabase Auth que puebla
-- app_metadata.app_permissions / app_metadata.app_roles a partir de las
-- tablas de user_management — el mismo claim que security-core lee en
-- src/auth/session.ts#getCurrentUser(). NO se ejecuta desde el paquete
-- npm: el hook se configura a mano en el dashboard de Supabase Auth
-- (Authentication → Hooks → Custom Access Token), apuntando a esta función
-- una vez copiada a supabase/migrations/ del proyecto.
--
-- Diseño: el hook agrega TODOS los permisos de TODOS los roles que el
-- usuario tiene en TODAS sus organizaciones activas. Esto significa que
-- `subject.permissions` (en TypeScript) es la unión global de permisos del
-- usuario, sin distinguir "en qué organización" tiene cada uno — la
-- distinción por organización la hace la PolicyFn ReBAC
-- (createOrgScopedPolicy/createOrgHierarchyPolicy en
-- src/policies/register-policies.ts), NO el claim. Ver README
-- §"Decisiones y supuestos" para la alternativa descartada (permisos
-- namespaced por organización dentro del claim) y por qué se prefirió
-- este approach más simple para v1.
--
-- Caveat de propagación (documentar en tu proyecto, igual que
-- AAL2_FRESHNESS_MS en security-core): un cambio de rol vía
-- updateMemberRole() NO actualiza el JWT ya emitido. El usuario afectado
-- sigue operando con los permisos viejos hasta el próximo refresh de
-- token (Supabase refresca el access token periódicamente; el máximo
-- tiempo de exposición al permiso viejo es la vida del access token
-- vigente, típicamente 1 hora por defecto). Si tu proyecto necesita
-- revocación inmediata, hay que forzar `supabase.auth.refreshSession()`
-- desde el cliente afectado o invalidar la sesión completa — fuera de
-- alcance de este paquete.

create or replace function user_management.custom_access_token_hook(event jsonb)
returns jsonb
language plpgsql
stable
as $$
declare
  claims jsonb;
  user_id uuid := (event ->> 'user_id')::uuid;
  permissions text[];
  roles text[];
begin
  select coalesce(array_agg(distinct rp.permission), array[]::text[])
  into permissions
  from user_management.organization_memberships m
  join user_management.role_permissions rp on rp.role = m.role
  where m.user_id = user_id and m.status = 'active';

  select coalesce(array_agg(distinct m.role), array[]::text[])
  into roles
  from user_management.organization_memberships m
  where m.user_id = user_id and m.status = 'active';

  claims := event -> 'claims';
  claims := jsonb_set(claims, '{app_metadata,app_permissions}', to_jsonb(permissions));
  claims := jsonb_set(claims, '{app_metadata,app_roles}', to_jsonb(roles));

  event := jsonb_set(event, '{claims}', claims);
  return event;
end;
$$;

-- Permisos: el hook lo invoca el rol interno de Supabase Auth
-- (supabase_auth_admin), NUNCA debe ser ejecutable por authenticated/anon
-- (mismo criterio que write_audit_log en security-core/sql/audit-schema.sql
-- — un RPC de claims invocable por cualquier cliente sería un vector de
-- escalación de privilegios directo).
revoke execute on function user_management.custom_access_token_hook from authenticated, anon, public;
grant execute on function user_management.custom_access_token_hook to supabase_auth_admin;
