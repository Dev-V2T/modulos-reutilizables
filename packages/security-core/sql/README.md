# SQL de referencia — `security-core`

Estos archivos **no se ejecutan desde el paquete npm**. Un paquete de código
no puede (ni debe) correr migraciones directamente contra el proyecto
Supabase del consumidor.

## Cómo usarlos

1. Copiá `rls-helpers.sql` y `audit-schema.sql` a `supabase/migrations/` de
   tu proyecto, con timestamps de migración apropiados para tu convención
   (ej. `20260714120000_security_core_rls_helpers.sql`).
2. Corré `supabase db push` (o el mecanismo de migraciones que use tu
   proyecto) para aplicarlas.
3. Ajustá los helpers de RLS a los nombres reales de tus tablas/columnas de
   permisos si difieren de los asumidos acá — ver comentarios en cada
   archivo, especialmente el nombre de los claims `app_permissions`/
   `app_roles` que debe coincidir con tu Custom Access Token Hook.

## Qué hace cada archivo

- **`rls-helpers.sql`**: funciones `auth_user_id()`, `has_permission(perm)`,
  `has_role(role_name)` para usar dentro de `USING`/`WITH CHECK` de tus
  policies RLS. `has_permission` debe evaluar exactamente el mismo
  `ActionRef` que usás del lado de TypeScript (`authz/types.ts`) — la doble
  verificación (TS + RLS) solo tiene valor si ambas capas chequean lo mismo.

- **`audit-schema.sql`**: crea el schema `audit`, la tabla append-only
  `audit.logs` (sin permisos de `UPDATE`/`DELETE` para roles de aplicación,
  ni siquiera para el propio actor) y la función `write_audit_log`
  (`SECURITY DEFINER`) que es la única vía de escritura permitida. Es el
  backend por defecto de `createSupabaseAuditSink()` en
  `src/audit/supabase-audit-sink.ts`.
