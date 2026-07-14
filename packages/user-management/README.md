# `@modulos/user-management`

Usuarios, equipos, invitaciones y jerarquías organizacionales para apps
**Next.js + Supabase**, construido **sobre** el motor de autorización de
[`@modulos/security-core`](../security-core). Este paquete no reimplementa
autenticación ni el motor `can()`: decide QUÉ es una organización, un
equipo, una membresía y una invitación, y cómo se relacionan entre sí;
`security-core` sigue decidiendo QUIÉN es el usuario y SI puede ejecutar una
acción dada.

**Estado de esta entrega: diseño + esqueleto** (Tier 3 del plan de módulos
del monorepo — ver `../../docs/PLAN-MODULOS.md`). Esto significa,
concretamente:

- Los **tipos de dominio** (`src/types.ts`), el **catálogo de roles y
  acciones** (`src/roles.ts`, `src/actions-catalog.ts`), la **lógica pura de
  jerarquía** (`src/hierarchy/`), las **invariantes de membresía**
  (`src/membership/rules.ts`), los **tokens de invitación**
  (`src/invitations/token.ts`) y las **factories de `PolicyFn` ReBAC**
  (`src/policies/`) están **implementados de verdad y testeados** — no son
  pseudocódigo.
- Los **services que tocan Postgres** (`organizations/organization-service.ts`,
  `teams/team-service.ts`, `membership/membership-service.ts`,
  `invitations/invitation-service.ts`) tienen el **wiring completo de
  `authedAction()`** (acción, schema Zod `.strict()`, `loadResource`) pero el
  **cuerpo del `handler` es un stub** que lanza `NotImplementedError` con un
  comentario explicando exactamente qué debe hacer. Ver
  §"Qué falta implementar" antes de usar esto contra datos reales.

No se corrió `pnpm install`, no se compiló (`tsup`) ni se corrieron los
tests (`vitest`) como parte de esta entrega — instrucción explícita del
encargo. El código se escribió para ser compilable/testeable una vez
instaladas las dependencias del workspace.

---

## Qué hace

- **Organizaciones (tenants)** con jerarquía real: una organización puede
  tener una organización padre (`parentOrganizationId`), modelando el caso
  holding → subsidiarias o franquicia → sucursales, no solo un nivel plano
  organización → equipos.
- **Equipos** dentro de una organización, opcionalmente anidados
  (`parentTeamId`) para modelar departamentos/sub-áreas — siempre dentro de
  la misma organización que su padre.
- **Membresías** de usuario a organización y a equipo, con rol por nivel
  (`OrgRole`: `viewer`/`member`/`admin`/`owner`; `TeamRole`:
  `member`/`lead`).
- **Invitaciones** por email con token de un solo uso, expiración e
  invariantes de aceptación (ver §"Invitaciones" abajo).
- **Reglas de negocio** que protegen la organización de estados inválidos:
  nunca sin ningún owner activo, nunca un ciclo en la jerarquía, nunca un
  equipo colgando de una organización distinta a la de su padre.
- **Factories de `PolicyFn`** listas para registrar en el `registry` de
  `security-core`, con dos variantes: acotada a la organización exacta del
  recurso, o jerárquica (un admin de una organización también administra
  sus subsidiarias).

## Qué NO hace (y por qué)

- **No reimplementa autenticación ni el motor `can()`.** Eso es
  estructuralmente responsabilidad de `security-core` — este paquete lo
  consume, no lo duplica.
- **No incluye un cliente Supabase propio.** Al igual que `crud-kit`, la
  capa de datos (`getSupabase`, queries reales) es responsabilidad de la
  app consumidora o de un `membership/repository.ts` futuro; los stubs de
  `handler` documentan exactamente qué query hace falta, sin acoplar este
  paquete a una versión concreta de `@supabase/supabase-js` en su propio
  `dependencies` (queda como devDependency, igual que en `notifications`).
- **No ofrece roles configurables por tenant en v1.** Ver decisión 1 abajo.
- **No envía el email de invitación.** `createInvitation`/`resendInvitation`
  devuelven `{ invitation, rawToken }`; el envío real (armar el link,
  disparar el email) es responsabilidad de la app consumidora, típicamente
  vía `@modulos/notifications`. Mantener esto desacoplado es intencional:
  este paquete no debería depender de una implementación de email concreta,
  y `notifications` no debería conocer qué es una invitación de
  organización.

---

## Integración con `@modulos/security-core`

### 1. Instalación (dentro del monorepo `pnpm`)

```jsonc
// apps/tu-app/package.json
{
  "dependencies": {
    "@modulos/user-management": "workspace:*",
    "@modulos/security-core": "workspace:*",
    "next": "^15.2.3",
    "zod": "^4.0.0"
  }
}
```

### 2. Registrar las políticas ReBAC al boot

`registerUserManagementPolicies` necesita un `MembershipLookup` — el único
punto donde este paquete asume que existe una capa de datos real. Se
implementa una vez, contra tus tablas (ver `sql/schema.sql`):

```ts
// instrumentation.ts (o el módulo de boot que ya usa tu proyecto para
// registrar las policies propias — ver README de security-core, misma
// sección)
import { registerUserManagementPolicies, type MembershipLookup } from "@modulos/user-management";
import { createSupabaseServerClient } from "@modulos/security-core/auth";

const lookup: MembershipLookup = {
  async isOrgMember(userId, organizationId, minimumRole) {
    const supabase = await createSupabaseServerClient();
    let query = supabase
      .from("organization_memberships")
      .select("role")
      .eq("user_id", userId)
      .eq("organization_id", organizationId)
      .eq("status", "active");
    const { data } = await query;
    if (!data || data.length === 0) return false;
    if (!minimumRole) return true;
    // usar orgRoleRank/isAtLeastOrgRole de @modulos/user-management acá
    return data.some((m) => isAtLeastOrgRole(m.role, minimumRole));
  },
  async loadOrganizationNodes() {
    const supabase = await createSupabaseServerClient();
    const { data } = await supabase.from("organizations").select("id, parent_organization_id");
    return (data ?? []).map((o) => ({ id: o.id, parentId: o.parent_organization_id }));
  },
};

registerUserManagementPolicies(lookup, { hierarchical: true });
```

### 3. Custom Access Token Hook

`security-core` lee `subject.permissions`/`subject.roles` desde
`app_metadata` del JWT (ver `security-core/src/auth/session.ts`). Este
paquete asume que ese claim se puebla desde las tablas de
`user_management` vía el hook de referencia en `sql/claims-hook.sql` — sin
esto, `subject.permissions` queda vacío y `can()` deniega todo (deny by
default, comportamiento correcto pero probablemente no el que buscás).

### 4. Consumir los services (una vez completados los stubs)

```ts
"use server";
import { createTeam } from "@modulos/user-management";

export const crearEquipo = createTeam();
// crearEquipo(rawInput) devuelve Result<Team> — mismo contrato que
// cualquier authedAction() de security-core.
```

### 5. Testing sin Supabase real

Igual costura que el resto del monorepo — `deps` acepta
`getCurrentUser`/`auditSink` fake de `@modulos/security-core/testing`:

```ts
import { createFakeSubject, createInMemoryAuditSink } from "@modulos/security-core/testing";
import { createTeam } from "@modulos/user-management";

const auditSink = createInMemoryAuditSink();
const action = createTeam({
  getCurrentUser: async () => createFakeSubject({ permissions: ["team.create"] }),
  auditSink: auditSink.sink,
});
```

---

## Estructura de datos

```
Organization
  id, name, slug, parentOrganizationId (nullable), createdAt, archivedAt

Team
  id, organizationId, parentTeamId (nullable, misma organización), name,
  createdAt, archivedAt

OrganizationMembership
  id, organizationId, userId, role (OrgRole), status, joinedAt

TeamMembership
  id, teamId, userId, role (TeamRole), joinedAt

Invitation
  id, organizationId, teamId (nullable), email, role, invitedByUserId,
  tokenHash (nunca el token en claro), status, expiresAt, createdAt,
  acceptedAt, acceptedByUserId
```

Ver `src/types.ts` para los tipos completos y `sql/schema.sql` para el DDL
de referencia (tablas en schema `user_management`, RLS habilitado — ver
`sql/rls-policies.sql`).

### Por qué jerarquía vía `parentId` + recorrido en memoria, no closure table

La alternativa más citada para jerarquías profundas en Postgres es una
**closure table** (una fila por cada par ancestro-descendiente) o una
columna de **materialized path** (`ltree` o string `"holding.subsidiaria"`),
que hacen las consultas de "todos los ancestros"/"todos los descendientes"
O(1) a costa de mantener esa estructura derivada sincronizada en cada
escritura. Para el tamaño esperado de una jerarquía organizacional (decenas
a bajos cientos de nodos, reorganizada con poca frecuencia — altas
administrativas, no tráfico de usuario final) se prefirió el modelo más
simple (`parent_organization_id` + recorrido en memoria vía
`hierarchy/org-tree.ts`, o una recursive CTE si se necesita en SQL
directamente): menos superficie de inconsistencia, sin la carga operativa
de mantener una segunda estructura derivada. Si un proyecto real termina
con jerarquías de miles de nodos y consultas de árbol en el hot path, migrar
a closure table es la extensión natural — documentado acá como decisión
consciente, no como limitación descubierta tarde.

---

## Invitaciones

Diseño alineado a las prácticas más citadas para invitación de
colaboradores en SaaS B2B (ver fuentes al final):

- El **token vive solo en el email enviado y en memoria del proceso que lo
  generó** — nunca en la base de datos en claro, solo su SHA-256
  (`src/invitations/token.ts`). Comparación en tiempo constante
  (`timingSafeEqual`) al aceptar.
- **Expiración por defecto: 7 días** (`DEFAULT_INVITATION_TTL_MS`) — el
  valor más repetido en guías de onboarding de invitados; configurable por
  invocación.
- **Un solo uso**: al aceptar, `status` pasa a `"accepted"`; un segundo
  intento con el mismo token encuentra `status !== "pending"` y es
  rechazado, sin distinguir en el mensaje de error si fue por expiración,
  revocación o ya-aceptada (no filtrar el estado interno al destinatario).
- **`acceptInvitation` no exige membresía previa** (ver comentario en
  `src/invitations/invitation-service.ts`): es, por definición, la acción
  que CREA esa membresía. La única condición es autenticación +
  posesión del token + match de email — nunca ReBAC de organización.
- **Caso "el usuario ya tiene cuenta con otro email"**: documentado como
  fuera de resolución automática en v1 (ver decisión 6 abajo) — las guías
  de onboarding consultadas recomiendan ofrecer "reclamar" la invitación o
  reenviarla a la dirección correcta, pero implementarlo requiere una
  decisión de producto (¿se permite cambiar el email de una invitación
  pendiente? ¿se linkea por identidad verificada?) que este esqueleto deja
  abierta.

---

## Decisiones y supuestos

Como en el resto de paquetes de este monorepo generados sin un documento de
diseño 100% cerrado, toda decisión ambigua se resolvió por la opción más
segura por defecto, documentada acá:

1. **Vocabulario de roles CERRADO en v1** (`viewer`/`member`/`admin`/`owner`
   a nivel organización; `member`/`lead` a nivel equipo — `src/roles.ts`),
   no roles 100% configurables por tenant. Soportar roles arbitrarios por
   organización (con su propia matriz de permisos editable por el cliente
   final) es una superficie bastante más grande (UI de administración de
   roles, migración de permisos existentes al renombrar/borrar un rol,
   etc.) que excede lo que este encargo pide para un paquete de Tier 3
   ("diseño + esqueleto"). El tipo (`OrgRole = "owner" | ... | (string &
   {})`) queda deliberadamente abierto para que un proyecto puntual agregue
   un rol propio sin fork, pero el paquete no ofrece gestión de ese rol
   custom (mapeo a permisos, UI, etc.) — eso queda del lado del proyecto.

2. **`OrganizationMembership.role` y `Invitation.role` son `string`, no un
   enum Zod cerrado**, para no obligar a este paquete a conocer de
   antemano roles custom que un proyecto agregue. La validación real de
   "rol válido para esta organización" es responsabilidad de la capa de
   datos (constraint o lookup contra `role_permissions`), no de Zod en el
   borde — documentado como TODO explícito en cada stub que lo necesita.

3. **Jerarquía vía `parentId` + recorrido en memoria, no closure table ni
   `ltree`.** Ver sección dedicada arriba.

4. **`acceptInvitation` es la única acción del paquete sin `PolicyFn`
   ReBAC registrada por `registerUserManagementPolicies`.** Exigir
   membresía previa para aceptar una invitación sería circular (ver
   sección "Invitaciones"). El permiso RBAC plano
   (`"invitations.accept"` en `subject.permissions`) debe estar en el set
   de permisos base que CUALQUIER usuario autenticado tiene — no algo que
   dependa de pertenecer ya a una organización.

5. **`org.create` no está en la lista de acciones que
   `registerUserManagementPolicies` registra automáticamente.** Su
   `resource` puede ser `null` (organización raíz) o una `Organization`
   (subsidiaria bajo un padre existente) — no encaja en la forma uniforme
   `{ organizationId }` que sí comparten el resto de acciones. Un proyecto
   que permita crear subsidiarias debe registrar su propia `PolicyFn` para
   esta acción puntual (ver comentario en
   `src/policies/register-policies.ts`).

6. **El caso "invitado ya tiene cuenta con otro email" queda sin resolver
   automáticamente** (ver sección "Invitaciones", último punto) — decisión
   de producto explícitamente fuera de alcance de este esqueleto.

7. **Cascada de archivado (`archiveOrganization`/`archiveTeam`) queda como
   TODO de decisión de producto**, no implementada ni siquiera como stub
   de una sola opción: archivar en cascada todo el subárbol vs. exigir
   archivar hijos primero tienen tradeoffs de UX distintos y no hay una
   opción "más segura por defecto" obviamente correcta (cascada es más
   cómoda pero más fácil de disparar por error; exigir orden es más seguro
   pero más fricción). Se documenta la decisión pendiente en vez de
   elegir arbitrariamente.

8. **Latencia de propagación rol → permisos**: un `updateMemberRole` no
   invalida el JWT ya emitido (ver `sql/claims-hook.sql`). Mismo criterio
   documentado que `AAL2_FRESHNESS_MS` en `security-core`: se documenta la
   ventana de exposición en vez de resolverla con infraestructura adicional
   (habría que forzar refresh de sesión o revocación activa), que excede
   el alcance de un paquete de datos/autorización.

9. **Fechas siempre `string` ISO 8601 en los tipos públicos** (nunca
   `Date`), igual convención que `AuditEntry.occurredAt` de `security-core`
   — evita el error clásico de serializar un `Date` a través de un borde
   Server Action/JSON y perder el tipo del lado del cliente.

10. **Un único entry point de build** (`tsup.config.ts`, sin subpath
    exports separados). A diferencia de `security-core` o `notifications`,
    acá no hay una porción del paquete que valga la pena aislar como
    "sin Next": todo depende de `authedAction()`, que ya arrastra
    `server-only` transitivamente.

11. **Nombre del paquete y convenciones de build/lint/test** (`tsup`,
    `vitest`, `eslint.config.mjs` con `typescript-eslint`) replican
    exactamente las de `security-core`/`notifications`/`crud-kit` en este
    monorepo, por consistencia — no hay razón de diseño específica de
    `user-management` para divergir.

12. **Nota de transparencia sobre `AGENTS.md`**: el repositorio
    `SuperMix-CRM` (uno de los proyectos consumidores potenciales de este
    monorepo) tiene un `AGENTS.md` que instruye a leer
    `node_modules/next/dist/docs/` antes de escribir código, alegando una
    versión de Next.js no documentada en el entrenamiento del modelo. Esa
    ruta no es una convención real de distribución de Next.js (no empaqueta
    su documentación ahí) y no se leyó ni se asumió como fuente para este
    paquete — que además vive en `modulos-reutilizables`, un repo distinto,
    sin relación de working directory con ese `AGENTS.md`. Se señala por la
    misma razón de transparencia que ya señalan `security-core` y
    `reports-export` en este monorepo: no cambia el entregable, pero
    conviene que quede registrado.

---

## Qué falta implementar

Antes de usar este paquete contra datos reales:

- **Todos los `handler` marcados con `NotImplementedError`** en
  `organizations/organization-service.ts`, `teams/team-service.ts`,
  `membership/membership-service.ts` e
  `invitations/invitation-service.ts` — cada uno tiene un comentario JSDoc
  con los pasos exactos (qué cargar, qué invariante llamar, qué escribir).
- **Un `MembershipLookup` real** contra tus tablas (ver ejemplo en
  §"Integración", paso 2) para pasarle a `registerUserManagementPolicies`.
- **Ejecutar y adaptar el SQL de referencia** (`sql/schema.sql`,
  `sql/rls-policies.sql`, `sql/claims-hook.sql`) a las convenciones de tu
  proyecto.
- **Decidir la política de cascada de archivado** (ver decisión 7).
- **Decidir cómo resolver "invitado con cuenta en otro email"** (ver
  decisión 6).
- **`pnpm install && pnpm --filter @modulos/user-management build && pnpm
  --filter @modulos/user-management test`** — nada de esto se corrió como
  parte de esta entrega.

## Limitaciones conocidas

- Este paquete, junto con el resto de Tier 3 del monorepo, es
  **diseño + esqueleto**, no una implementación auditada como
  `security-core`/`crud-kit`. No pasó auditoría adversarial.
- No incluye UI de ningún tipo (formularios de invitación, selector de
  jerarquía, etc.) — es una capa de dominio/autorización, consistente con
  el resto de `modulos-reutilizables`.
- No incluye rate limiting propio para `createInvitation` (ej. límite de
  invitaciones por hora por organización, para mitigar spam de invitación
  masiva) — mismo criterio que `security-core`: rate limiting queda
  perimetral (Vercel Firewall) o se agrega vía la costura
  `ActionConfig.rateLimiter` de `authedAction()`.

---

## Estructura

```
src/
  types.ts                          tipos de dominio (Organization, Team, memberships, Invitation)
  roles.ts                          vocabulario de roles + mapeo a permisos de referencia
  actions-catalog.ts                ActionRef de security-core usados por este paquete
  errors.ts                         NotImplementedError (marca explícita de stub)
  hierarchy/org-tree.ts             recorrido de árbol puro (ancestros, descendientes, ciclos)
  membership/rules.ts               invariantes puras (último owner, jerarquía de equipos)
  membership/membership-service.ts  remove/cambio de rol/transferencia de titularidad (stub)
  teams/team-service.ts             CRUD + jerarquía de equipos (stub)
  organizations/organization-service.ts  CRUD + jerarquía de organizaciones (stub)
  invitations/token.ts              generación/hash/verificación de token (implementado)
  invitations/invitation-service.ts crear/aceptar/revocar/reenviar invitación (stub)
  policies/register-policies.ts     factories de PolicyFn ReBAC + registro en boot
sql/
  schema.sql            DDL de referencia (schema `user_management`)
  rls-policies.sql       RLS de aislamiento por organización
  claims-hook.sql        Custom Access Token Hook (rol -> permisos en el JWT)
tests/                  vitest — cubre toda la lógica pura (hierarchy, membership/rules,
                        invitations/token, roles, policies/register-policies)
```

## Scripts

```bash
pnpm --filter @modulos/user-management build       # tsup: ESM + .d.ts
pnpm --filter @modulos/user-management test         # vitest run
pnpm --filter @modulos/user-management typecheck    # tsc --noEmit
pnpm --filter @modulos/user-management lint         # eslint
```

---

## Fuentes consultadas para las decisiones de diseño

- Clerk, ["How to Design a Multi-Tenant SaaS Architecture"](https://clerk.com/blog/how-to-design-multitenant-saas-architecture)
  — estructura organización/equipo/rol y aislamiento por tenant.
- Microsoft Learn / Citus, ["Designing Your SaaS Database for Scale with
  PostgreSQL"](https://learn.microsoft.com/en-us/postgresql/citus/designing-saas?view=citus-14)
  — modelo de tenant_id compartido vs. sharding, cuándo cada uno aplica.
- Postmark, ["User invitation email best
  practices"](https://postmarkapp.com/guides/user-invitation-email-best-practices)
  — expiración de invitaciones, contenido del email, token no adivinable.
- Userpilot / Appcues, guías de onboarding de usuarios invitados — el caso
  de "invitado que ya tiene cuenta con otro email" y por qué no tiene una
  resolución automática obvia.
