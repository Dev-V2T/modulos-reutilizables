-- rls-policies.sql
-- SQL de referencia, NO se ejecuta desde el paquete npm. Este es el LÍMITE
-- REAL de qué fila puede leer/escribir cada usuario — mismo principio que
-- documentan @modulos/security-core y @modulos/scheduling: `can()` +
-- `createDocumentAccessPolicy()` del lado TypeScript son un gate de
-- aplicación (más rápido de iterar, con mejores mensajes de error), RLS es
-- lo que de verdad decide a nivel de Postgres. Ambas capas deben leer la
-- MISMA fuente de ACL (esta tabla) para no poder desincronizarse.
--
-- Asume:
--   - Un claim JWT `permissions` (text[]) con los mismos strings que
--     `subject.permissions` de security-core (ej. "documents.view").
--     Este es el gate GRUESO — igual que en `policy-engine.ts` de
--     security-core, ninguna fila es visible sin el permiso correspondiente,
--     sin importar lo que diga `document_acl_entries`.
--   - Un claim JWT `roles` (text[]), para resolver entradas de ACL con
--     `principal_type = 'role'`.
--   - Un claim JWT `team_ids` (uuid[]) con los equipos a los que pertenece
--     el usuario actual, poblado por el MISMO mecanismo que debería usar la
--     implementación real de `TeamMembershipResolver` del lado TypeScript
--     (ver README, "Decisiones y supuestos") — para que ambas capas nunca
--     puedan desincronizarse.
-- Ajustar los nombres de claim a como los publique el proyecto consumidor.

alter table document_management.documents enable row level security;
alter table document_management.document_versions enable row level security;
alter table document_management.document_acl_entries enable row level security;
alter table document_management.renewal_alerts enable row level security;

create or replace function document_management.jwt_permissions()
returns text[]
language sql
stable
as $$
  select coalesce(
    array(select jsonb_array_elements_text(
      coalesce(auth.jwt() -> 'app_metadata' -> 'permissions', '[]'::jsonb)
    )),
    '{}'::text[]
  );
$$;

create or replace function document_management.jwt_roles()
returns text[]
language sql
stable
as $$
  select coalesce(
    array(select jsonb_array_elements_text(
      coalesce(auth.jwt() -> 'app_metadata' -> 'roles', '[]'::jsonb)
    )),
    '{}'::text[]
  );
$$;

create or replace function document_management.jwt_team_ids()
returns uuid[]
language sql
stable
as $$
  select coalesce(
    array(select jsonb_array_elements_text(
      coalesce(auth.jwt() -> 'app_metadata' -> 'team_ids', '[]'::jsonb)
    )::uuid),
    '{}'::uuid[]
  );
$$;

-- Encapsula el chequeo de "¿tiene `permission` sobre `doc_id`?": bypass de
-- dueño (ver README, decisión 2) + entradas de ACL vigentes (no vencidas)
-- para user/role/team. Marcada `security_definer` porque debe poder leer
-- `document_acl_entries` de OTRO usuario (las entradas de ACL no son
-- propias del subject) incluso cuando quien ejecuta la query es un usuario
-- final con RLS estricta sobre esa tabla.
create or replace function document_management.has_document_permission(
  doc_id uuid,
  required_permission text
)
returns boolean
language sql
stable
security definer
set search_path = document_management, public
as $$
  select
    exists (
      select 1 from document_management.documents d
      where d.id = doc_id and d.owner_id = auth.uid()
    )
    or exists (
      select 1 from document_management.document_acl_entries e
      where e.document_id = doc_id
        and e.permission = required_permission
        and (e.expires_at is null or e.expires_at > now())
        and (
          (e.principal_type = 'user' and e.principal_id = auth.uid()::text)
          or (e.principal_type = 'role' and e.principal_id = any (document_management.jwt_roles()))
          or (e.principal_type = 'team' and e.principal_id::uuid = any (document_management.jwt_team_ids()))
        )
    );
$$;

create policy "documents_select" on document_management.documents
  for select
  using (
    'documents.view' = any (document_management.jwt_permissions())
    and document_management.has_document_permission(id, 'view')
  );

create policy "documents_update" on document_management.documents
  for update
  using (
    'documents.edit' = any (document_management.jwt_permissions())
    and document_management.has_document_permission(id, 'edit')
  )
  with check (
    'documents.edit' = any (document_management.jwt_permissions())
    and document_management.has_document_permission(id, 'edit')
  );

create policy "documents_delete" on document_management.documents
  for delete
  using (
    'documents.delete' = any (document_management.jwt_permissions())
    and document_management.has_document_permission(id, 'delete')
  );

-- INSERT no depende de `has_document_permission()` (el documento todavía no
-- existe) — solo del permiso RBAC grueso, mismo criterio que documenta
-- `access/policy.ts` sobre por qué "documents.create" no tiene PolicyFn.
create policy "documents_insert" on document_management.documents
  for insert
  with check ('documents.create' = any (document_management.jwt_permissions()));

-- document_versions hereda visibilidad del documento padre: ver una
-- versión requiere poder ver el documento.
create policy "document_versions_select" on document_management.document_versions
  for select
  using (document_management.has_document_permission(document_id, 'view'));

create policy "document_versions_insert" on document_management.document_versions
  for insert
  with check (
    'documents.edit' = any (document_management.jwt_permissions())
    and document_management.has_document_permission(document_id, 'edit')
  );

-- Nunca UPDATE/DELETE de versiones desde el rol "authenticated": son
-- inmutables por diseño (ver README, decisión 4/5) — el único cambio de
-- status permitido ("active" -> "superseded") lo hace el propio backend
-- (`service_role`, que bypassea RLS) como parte de `addVersion()`.
revoke update, delete on document_management.document_versions from authenticated, anon;

-- Solo quien tiene "manage_acl" sobre el documento puede ver/otorgar/revocar
-- accesos — otorgar acceso es en sí mismo una operación sensible (ver
-- `createGrantDocumentAccessAction()` en security/authorized-actions.ts).
create policy "document_acl_entries_select" on document_management.document_acl_entries
  for select
  using (
    'documents.manage_acl' = any (document_management.jwt_permissions())
    and document_management.has_document_permission(document_id, 'manage_acl')
  );

create policy "document_acl_entries_insert" on document_management.document_acl_entries
  for insert
  with check (
    'documents.manage_acl' = any (document_management.jwt_permissions())
    and document_management.has_document_permission(document_id, 'manage_acl')
  );

create policy "document_acl_entries_delete" on document_management.document_acl_entries
  for delete
  using (
    'documents.manage_acl' = any (document_management.jwt_permissions())
    and document_management.has_document_permission(document_id, 'manage_acl')
  );

-- renewal_alerts: mismo criterio que scheduling.reminders — la escritura
-- real (marcar sent/failed) es responsabilidad del worker/cron corriendo
-- con `service_role` (bypassea RLS). Un cliente autenticado puede a lo sumo
-- LEER las alertas de un documento que puede ver, nunca escribirlas.
create policy "renewal_alerts_select" on document_management.renewal_alerts
  for select
  using (document_management.has_document_permission(document_id, 'view'));

revoke insert, update, delete on document_management.renewal_alerts from authenticated, anon;
