-- rls-policies.sql
-- Policies RLS de referencia para las tablas de schema.sql. Se apoyan en
-- los helpers de security-core (public.auth_user_id(), public.has_permission())
-- — copiá primero sql/rls-helpers.sql de @modulos/security-core si tu
-- proyecto todavía no lo tiene. NO se ejecuta desde el paquete npm.
--
-- Principio general (igual que security-core): RLS es la frontera REAL de
-- aislamiento entre organizaciones a nivel de base de datos; `can()` en
-- TypeScript es la frontera de UX/mensajes de error legibles y de
-- lógica ABAC/ReBAC más rica (jerarquía). Ninguna de las dos reemplaza a
-- la otra — ver README §"Decisiones y supuestos" sobre defensa en
-- profundidad.

-- is_org_member(org_id): true si el usuario autenticado tiene una
-- membresía activa en esa organización, a cualquier rol.
create or replace function user_management.is_org_member(org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = user_management, public
as $$
  select exists (
    select 1
    from user_management.organization_memberships m
    where m.organization_id = org_id
      and m.user_id = public.auth_user_id()
      and m.status = 'active'
  );
$$;

-- is_org_admin(org_id): true si el rol es 'admin' u 'owner'. Nombres de rol
-- hardcodeados a propósito (coinciden con src/roles.ts#ORG_ROLES) — si tu
-- proyecto agrega un rol custom con privilegios equivalentes a admin,
-- actualizá esta función también.
create or replace function user_management.is_org_admin(org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = user_management, public
as $$
  select exists (
    select 1
    from user_management.organization_memberships m
    where m.organization_id = org_id
      and m.user_id = public.auth_user_id()
      and m.status = 'active'
      and m.role in ('admin', 'owner')
  );
$$;

-- ------------------------------------------------------------- organizations
create policy organizations_select on user_management.organizations
  for select using (user_management.is_org_member(id));

create policy organizations_update on user_management.organizations
  for update using (user_management.is_org_admin(id));

-- Insert/delete de organizaciones NO se modela como policy RLS simple: la
-- jerarquía (parent_organization_id) y "quién puede crear debajo de quién"
-- es precisamente el ReBAC que resuelve
-- policies/register-policies.ts#createOrgHierarchyPolicy en TypeScript. Si
-- tu proyecto quiere además una policy RLS de insert como defensa en
-- profundidad, la condición mínima segura es "el usuario está autenticado"
-- (deja pasar cualquier estructura; TS es quien valida jerarquía).
create policy organizations_insert on user_management.organizations
  for insert with check (public.auth_user_id() is not null);

-- ------------------------------------------------------------------- teams
create policy teams_select on user_management.teams
  for select using (user_management.is_org_member(organization_id));

create policy teams_insert on user_management.teams
  for insert with check (user_management.is_org_admin(organization_id));

create policy teams_update on user_management.teams
  for update using (user_management.is_org_admin(organization_id));

-- --------------------------------------------------- organization_memberships
create policy org_memberships_select on user_management.organization_memberships
  for select using (user_management.is_org_member(organization_id));

create policy org_memberships_write on user_management.organization_memberships
  for all
  using (user_management.is_org_admin(organization_id))
  with check (user_management.is_org_admin(organization_id));

-- ---------------------------------------------------------- team_memberships
create policy team_memberships_select on user_management.team_memberships
  for select using (
    exists (
      select 1 from user_management.teams t
      where t.id = team_id and user_management.is_org_member(t.organization_id)
    )
  );

create policy team_memberships_write on user_management.team_memberships
  for all
  using (
    exists (
      select 1 from user_management.teams t
      where t.id = team_id and user_management.is_org_admin(t.organization_id)
    )
  );

-- ------------------------------------------------------------- invitations
-- SELECT/write de administración: solo admins de la organización.
create policy invitations_admin_select on user_management.invitations
  for select using (user_management.is_org_admin(organization_id));

create policy invitations_admin_write on user_management.invitations
  for all
  using (user_management.is_org_admin(organization_id))
  with check (user_management.is_org_admin(organization_id));

-- Aceptación: el destinatario de la invitación (identificado por email,
-- NUNCA por estar ya autenticado como cualquier usuario) puede leer SU
-- PROPIA invitación pendiente para completar el flujo de aceptación, sin
-- ser todavía miembro de la organización — ver comentario en
-- src/invitations/invitation-service.ts sobre por qué `accept` no exige
-- membresía previa. `auth.jwt() ->> 'email'` es el email verificado del
-- JWT de Supabase Auth, no un campo que el cliente pueda falsear.
create policy invitations_self_select_by_email on user_management.invitations
  for select using (lower(email) = lower(auth.jwt() ->> 'email'));
