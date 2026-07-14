# SQL de referencia — `user-management`

Estos archivos **no se ejecutan desde el paquete npm**. Un paquete de código
no puede (ni debe) correr migraciones directamente contra el proyecto
Supabase del consumidor — mismo criterio que `security-core/sql/`.

## Cómo usarlos

1. Copiá `schema.sql`, `rls-policies.sql` y (si tu proyecto usa Supabase
   Auth) `claims-hook.sql` a `supabase/migrations/` de tu proyecto, con
   timestamps apropiados y **en ese orden** (policies referencian tablas de
   `schema.sql`).
2. Copiá también `security-core/sql/rls-helpers.sql` si tu proyecto todavía
   no lo tiene — `rls-policies.sql` usa `public.auth_user_id()`.
3. Corré tus migraciones (`supabase db push` o equivalente).
4. Si usás Custom Access Token Hook: configurá en el dashboard de Supabase
   Auth (Authentication → Hooks → Custom Access Token) que apunte a
   `user_management.custom_access_token_hook`.
5. Seedeá `user_management.role_permissions` con el contenido de
   `src/roles.ts#DEFAULT_ORG_ROLE_PERMISSIONS` (o tu propio mapeo, si tu
   proyecto extendió el vocabulario de roles) — es la fuente de verdad real
   en producción, el objeto TS es solo un espejo de referencia.

## Qué hace cada archivo

- **`schema.sql`**: tablas `organizations`, `teams`,
  `organization_memberships`, `team_memberships`, `invitations`,
  `role_permissions`, todas en el schema `user_management` (no `public`).
  Habilita RLS en todas; las policies concretas viven aparte.
- **`rls-policies.sql`**: aislamiento por organización a nivel de fila —
  la frontera REAL de "un tenant no puede ver datos de otro", independiente
  de que la capa TypeScript también verifique con `can()`.
- **`claims-hook.sql`**: Custom Access Token Hook que puebla
  `app_metadata.app_permissions`/`app_roles` del JWT a partir de las
  membresías activas del usuario — el mismo claim que
  `security-core/src/auth/session.ts#getCurrentUser()` ya sabe leer.
