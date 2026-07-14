# SQL de referencia — `@modulos/document-management`

Estos archivos **no se ejecutan** desde el paquete npm (ni desde `pnpm
install`, ni desde ningún script). Son referencia para copiar a
`supabase/migrations/` del proyecto consumidor y adaptar nombres de
columnas/claims a su modelo real.

- `schema.sql`: tablas (`documents`, `document_versions`,
  `document_acl_entries`, `renewal_alerts`). `document_acl_entries` es la
  pieza central del paquete: control de acceso **por documento**, no por
  `folder_id` (esa columna existe solo para agrupar en la UI y nunca se
  consulta en ninguna policy).
- `rls-policies.sql`: políticas RLS que replican, a nivel de Postgres, el
  mismo chequeo que hace `createDocumentAccessPolicy()` del lado
  TypeScript (`src/access/policy.ts`) — bypass de dueño + entradas de ACL
  vigentes para `user`/`role`/`team`, siempre detrás del gate RBAC grueso
  (`documents.view`/`edit`/`delete`/`manage_acl` en el claim
  `permissions`). **Es el límite real de qué filas ve/edita cada query** —
  la policy de TypeScript es un gate de aplicación, no un reemplazo de
  esto. Ver README principal, "Decisiones y supuestos".

Ambos archivos asumen `auth.uid()`/`auth.jwt()` de Supabase Auth y un
Custom Access Token Hook que publica `permissions`, `roles` y `team_ids` en
`app_metadata` — mismo mecanismo que documenta `@modulos/security-core`.
