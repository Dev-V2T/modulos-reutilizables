# `@modulos/scheduling`

**Estado: diseño + esqueleto (tier 3 del build nocturno).** Este paquete NO
tiene implementación completa: los tipos principales, la SQL de referencia y
el diseño de cada pieza están fijados y documentados, pero la mayoría de las
funciones son stubs con un comentario que describe exactamente el algoritmo
previsto — ver §"Decisiones y supuestos" para qué partes SÍ están
implementadas (las suficientemente chicas/puras como para resolverlas sin
riesgo dentro de un esqueleto) y §"Limitaciones conocidas" para el resto.

Agendamiento de turnos/citas con recordatorios, para apps **Next.js +
Supabase**: detección de solapamiento (double-booking), recurrencia (RFC
5545/RRULE), y **visibilidad de turnos limitada por rol/equipo** — un
vendedor ve solo los suyos, salvo permiso de gerente para ver los de su
equipo.

Construido **sobre** `@modulos/security-core` para autorización (`can()`,
`Subject`, `authedAction()`), nunca reimplementándola en paralelo. Los
recordatorios se despachan vía una interfaz inyectable
(`ReminderDispatcher`) — este paquete **no depende en runtime de
`@modulos/notifications`** (ver decisión 6 más abajo).

---

## Instalación

Dentro de este monorepo (`pnpm` workspaces):

```jsonc
// apps/tu-app/package.json
{
  "dependencies": {
    "@modulos/scheduling": "workspace:*",
    "@modulos/security-core": "workspace:*",
    "zod": "^4.0.0"
  }
}
```

Si el paquete viviera en otro repo: `"@modulos/scheduling":
"github:tu-org/scheduling#v0.1.0"`.

El **núcleo** (`@modulos/scheduling`, entry principal), **`/reminders`** y
**`/visibility`** son deliberadamente **agnósticos de Next.js** (no importan
`next` en ningún punto del grafo): corren igual dentro de una Server Action,
un worker de cola, un cron externo (Supabase Edge Function con `pg_cron`,
Vercel Cron, Inngest) o un script. Solo **`/security`** requiere
`next`/`server-only` (transitivamente, vía `authedAction()` de
`security-core`) — importalo únicamente si vas a exponer turnos como Server
Actions autorizadas.

---

## Integración con `@modulos/security-core`

Este paquete no reimplementa autenticación, autorización ni auditoría — usa
lo real de `security-core`:

- **`Subject`** (`id`, `permissions`, `roles`, ...) es el tipo de usuario
  autenticado en todo este paquete — importado con `import type` desde
  `@modulos/security-core/authz`, costo de runtime cero.
- **`can()`** es la base de `resolveVisibilityScope()` (ver abajo): evalúa
  permisos como `scheduling.appointments.view.own` /
  `.view.team` / `.view.all` exactamente como evalúa cualquier otra acción
  de `security-core` — deny-by-default, sin lógica de autorización paralela.
- **`authedAction()`** es lo que envuelve `createScheduleAppointmentAction()`
  / `createCancelAppointmentAction()` en `@modulos/scheduling/security`:
  Origin check → `getUser()` → Zod `.strict()` → `can()` → handler →
  auditoría no bloqueante → `Result<T>` de `security-core`.

`security-core` es **agnóstico de negocio a propósito** (su `Subject` no
tiene `teamId` ni jerarquía de equipos — ver su `authz/types.ts`). Este
paquete respeta esa frontera: la resolución de "a qué equipo pertenece
este vendedor / a quién gerencia este manager" es una costura inyectable
propia (`TeamResolver`), no algo que se le pida a `security-core`. Ver
decisión 1.

---

## Uso

### 1. Registrar los permisos de visibilidad (Custom Access Token Hook de Supabase)

`resolveVisibilityScope()` evalúa tres permisos por prefijo de recurso, de
mayor a menor privilegio:

```
scheduling.appointments.view.all    -> ve todos los turnos
scheduling.appointments.view.team   -> ve los suyos + los de su equipo
scheduling.appointments.view.own    -> ve solo los suyos
```

Un vendedor típico tiene solo `.view.own` en `subject.permissions`; un
gerente tiene además `.view.team`; un admin, `.view.all`. Estos strings deben
coincidir exactamente con lo que el Custom Access Token Hook de Supabase
pone en el JWT — mismo mecanismo que documenta `security-core`.

### 2. Implementar `TeamResolver` sobre tu propio modelo de equipos

```ts
// src/scheduling/team-resolver.ts
import type { TeamResolver } from "@modulos/scheduling/visibility";

export const teamResolver: TeamResolver = {
  async resolveManagedOwnerIds(subject) {
    // Ejemplo: tabla propia `team_members(manager_id, member_id)`.
    const { data } = await supabaseAdmin
      .from("team_members")
      .select("member_id")
      .eq("manager_id", subject.id);
    return [subject.id, ...(data ?? []).map((r) => r.member_id)];
  },
};
```

### 3. Resolver visibilidad antes de listar turnos

```ts
import { resolveVisibilityScope } from "@modulos/scheduling/visibility";

const { scope, ownerIds } = await resolveVisibilityScope(subject, {
  permissionPrefix: "scheduling.appointments",
  teamResolver, // requerido si el subject puede tener scope "team"
});

if (scope === "none") {
  // el subject no tiene ningún permiso de agendamiento: no listar nada
}
// scope "own"  -> filtrar por ownerId = subject.id
// scope "team" -> filtrar por ownerId in ownerIds
// scope "all"  -> sin filtro adicional de owner (la RLS igual sigue aplicando)
```

### 4. Construir el servicio de turnos (implementación pendiente — ver stub)

```ts
import { createAppointmentService } from "@modulos/scheduling";

const appointmentService = createAppointmentService({
  store: mySupabaseBackedAppointmentStore, // implementás AppointmentStore
  conflictOptions: { bufferMinutes: 10 },
});
```

### 5. Exponer como Server Actions autorizadas

```ts
"use server";
import {
  createScheduleAppointmentAction,
  createCancelAppointmentAction,
} from "@modulos/scheduling/security";

export const scheduleAppointment = createScheduleAppointmentAction({
  createAction: "scheduling.appointments.create",
  service: appointmentService,
});

export const cancelAppointment = createCancelAppointmentAction({
  cancelAction: "scheduling.appointments.cancel",
  service: appointmentService,
});
```

### 6. Recordatorios: calcular cuándo, no cómo

```ts
import { buildRemindersForAppointment, selectDueReminders } from "@modulos/scheduling/reminders";

const reminders = buildRemindersForAppointment(appointment, [
  { channel: "email", offsetMinutesBeforeStart: 1440, templateId: "recordatorio-24h" },
  { channel: "sms", offsetMinutesBeforeStart: 60, templateId: "recordatorio-1h" },
]);
// -> guardar `reminders` en scheduling.reminders (ver sql/schema.sql)
```

El despacho real (`dispatchDueReminders()`, hoy stub) corre desde un
cron/worker externo y llama a un `ReminderDispatcher` que el proyecto
consumidor implementa, típicamente delegando en `@modulos/notifications`:

```ts
import type { ReminderDispatcher } from "@modulos/scheduling/reminders";
import { notificationService } from "../notificaciones/service";

export const dispatcher: ReminderDispatcher = {
  async dispatch(reminder, appointment) {
    const r = await notificationService.enviar(
      reminder.templateId,
      { userId: appointment.ownerId },
      { turno: appointment.title, inicio: appointment.startsAt }
    );
    return r.ok ? { ok: true, data: undefined } : { ok: false, error: { code: "INTERNAL_ERROR", message: r.error.message } };
  },
};
```

---

## Estructura de datos

Ver `sql/schema.sql` (comentado) y `sql/rls-policies.sql`. Resumen:

```
scheduling.appointments          -- turno base (único si no es recurrente,
                                  -- u ocurrencia "plantilla" si lo es)
  id, owner_id, time_zone, status, title, description, subject_ref,
  resource_ids[], recurrence_rule_id, metadata, starts_at, ends_at

scheduling.recurrence_rules      -- una fila por serie recurrente
  id, appointment_id, rrule (texto RFC 5545), exception_dates[]

scheduling.appointment_instances -- ocurrencias materializadas de una serie,
                                  -- en una ventana rodante (ver decisión 4)
  id, appointment_id, recurrence_rule_id, status, is_override,
  starts_at, ends_at

scheduling.reminders             -- recordatorios calculados por turno
  id, appointment_id, channel, offset_minutes_before_start, send_at,
  status, template_id
```

`appointments_no_overlap_per_owner` (`EXCLUDE USING gist` sobre
`tsrange(starts_at, ends_at)` particionado por `owner_id`) es el límite real
anti-doble-reserva — ver decisión 5.

---

## Investigación previa (julio 2026) y decisiones derivadas

Antes de fijar el diseño se buscaron fuentes de buenas prácticas recientes:

1. **Prevención de doble-reserva a nivel de base de datos** (guías 2026
   sobre diseño de sistemas de booking/calendarios — Acuity, OnceHub, Cal.com,
   y una nota de arquitectura de un sistema de reservas moderno en Medium).
   Confirman el enfoque: el chequeo debe bloquear el solapamiento **al nivel
   de la base de datos**, no confiar en un chequeo de aplicación previo a la
   escritura (que siempre tiene una ventana de carrera entre dos requests
   concurrentes). Adoptado literalmente: `appointments_no_overlap_per_owner`
   (`EXCLUDE USING gist`) en `sql/schema.sql` es la garantía real;
   `findConflicts()` en TypeScript es solo feedback rápido de UX antes de
   llegar ahí (ver decisión 5).

2. **RLS por jerarquía de equipo (manager ve el equipo, RLS combinando
   condiciones con OR)** (documentación oficial de PostgreSQL sobre Row
   Security Policies + guías 2026 de RLS con jerarquía de roles). Confirma
   el patrón de `rls-policies.sql`: una policy por tier (own/team/all),
   combinadas automáticamente con OR al ser todas "permissive" (el default
   de Postgres) — no hace falta una sola policy gigante con un `CASE`.
   También confirma que `BYPASSRLS`/rol dueño de tabla bypasean RLS por
   completo, razón por la que el worker de recordatorios (que necesita leer
   `reminders` de cualquier `owner_id`) debe correr con `service_role`, no
   con un JWT de usuario final.

3. **Recurrencia vía RRULE/RFC 5545 + tabla de instancias materializadas
   para exceptions** (Nylas "The Deceptively Complex World of Calendar
   Events and RRULEs", y una guía 2026 sobre almacenamiento de eventos
   recurrentes en base de datos). Confirma el esquema híbrido de
   `sql/schema.sql` (evento base + `recurrence_rules.rrule` como texto +
   `appointment_instances` para materializar/overridear ocurrencias
   puntuales) en vez de expandir la recurrencia a filas infinitas o
   reinventar el parseo de RRULE a mano — de ahí la dependencia a la
   librería `rrule` (implementación de referencia de RFC 5545, sin
   dependencias propias).

Fuentes consultadas (vía búsqueda web, julio 2026): guías de prevención de
doble-reserva (Acuity Scheduling, OnceHub, Cal.com, artículo de arquitectura
de booking systems en Medium), documentación oficial de PostgreSQL sobre Row
Security Policies y guías 2026 de RLS con jerarquía de roles/manager
override, y el artículo de Nylas sobre RRULEs junto con una guía 2026 de
almacenamiento de eventos recurrentes.

---

## Decisiones y supuestos

Cada punto donde el enunciado dejaba una decisión abierta, resuelto con la
opción más segura por defecto:

1. **`TeamResolver` es una costura inyectable, no un esquema que este
   paquete imponga.** `@modulos/security-core` es agnóstico de negocio a
   propósito: su `Subject` no tiene `teamId`/jerarquía de gerentes (ver su
   `authz/types.ts`). Las jerarquías de equipo varían mucho entre clientes
   (tabla `team_members`, `org_units` anidados, un claim plano). En vez de
   asumir una de esas formas, `visibility/types.ts` define solo el contrato
   mínimo (`resolveManagedOwnerIds(subject): Promise<string[]>`) — mismo
   criterio que `getSupabase(subject)` en `@modulos/crud-kit` o
   `IdempotencyStore` en `@modulos/notifications`.

2. **Sin ningún permiso de agendamiento -> scope `"none"`, no `"own"`.**
   `resolveVisibilityScope()` evalúa `.view.all` → `.view.team` → `.view.own`
   y devuelve el primer tier que matchea; si ninguno matchea, `"none"` (ver
   nada). Se descartó devolver `"own"` por defecto porque asumiría
   implícitamente que todo `Subject` autenticado es "un vendedor con turnos
   propios" — no es un supuesto seguro para un paquete agnóstico de rol.
   Coincide con la filosofía deny-by-default de `can()` en `security-core`
   (nunca falla abierto).

3. **`view.team` sin `TeamResolver` configurado -> lanza, no degrada
   silenciosamente.** Si `can()` confirma que el subject tiene el permiso de
   gerente pero el módulo consumidor no proveyó un `TeamResolver`, es un bug
   de integración (falta cablear la costura), no un caso de negocio válido.
   Degradar a `"own"` ocultaría el error mostrando MENOS de lo que el
   permiso otorga sin avisar; degradar a `"all"` mostraría MÁS de lo debido.
   Se prefirió fallar ruidosamente (`throw`) — más fácil de detectar en
   desarrollo/tests que un bug de visibilidad silencioso en producción.

4. **Recurrencia: ventana rodante materializada, no expansión infinita ni
   parseo propio de RRULE.** Se adopta la librería `rrule` (RFC 5545) como
   dependencia real (no peer: es una utilidad pura sin conflicto de versión
   esperable con Next/React/Supabase). `expandRecurrence()` es responsable
   solo de expandir dentro de una ventana finita (ver README §"Investigación
   previa", punto 3); materializar/repoblar `appointment_instances`
   periódicamente es responsabilidad de `AppointmentService`
   (`core/appointment-service.ts`), que decide el tamaño de la ventana (ej.
   90 días) según las necesidades del proyecto — este paquete no lo fija
   como constante porque varía mucho por dominio (un salón agenda semanas
   vista, un centro médico puede agendar meses vista).

5. **Doble defensa contra solapamiento: TypeScript (UX) + `EXCLUDE`
   constraint (real).** `findConflicts()`/`overlaps()` en
   `core/conflict-detection.ts` SÍ están completamente implementados (a
   diferencia del resto del paquete) porque son lógica pura, chica, y
   central al requisito de negocio — pero se documentan explícitamente como
   gate de UX/fail-fast, no como el control real. El control real es
   `appointments_no_overlap_per_owner` en `sql/schema.sql` (`EXCLUDE USING
   gist` sobre `tsrange(starts_at, ends_at)` particionado por `owner_id`),
   que no tiene ventana de carrera entre dos requests concurrentes — mismo
   principio que ya documentan `security-core`/`crud-kit` sobre RLS como
   límite real y la autorización de aplicación como gate previo.

6. **Recordatorios desacoplados de `@modulos/notifications` — sin
   dependencia en runtime.** `@modulos/notifications` NO aparece en
   `dependencies` ni `peerDependencies` de este paquete. `ReminderDispatcher`
   (`reminders/types.ts`) es la única costura: calcula QUÉ y CUÁNDO
   (`sendAt`, `templateId`), nunca CÓMO se envía. Se descartó una
   dependencia directa porque (a) un proyecto podría no usar
   `@modulos/notifications` en absoluto (ej. enviar recordatorios solo por
   WhatsApp Business API directo), y (b) evita un ciclo de acoplamiento
   entre dos paquetes de este mismo monorepo que deberían poder evolucionar
   por separado. El ejemplo de integración en el README (§Uso, punto 6)
   muestra cómo conectarlos en el proyecto consumidor.

7. **`Result<T>` propio (`src/result.ts`), no el de `security-core`.**
   Idéntico razonamiento que documenta `@modulos/notifications` (su README,
   decisión 1): importar el `Result` real de `security-core` arrastra
   `next/headers`/`next/navigation` a nivel de módulo vía
   `@modulos/security-core/actions`, rompiendo el objetivo de que el núcleo
   (detección de conflictos, recurrencia, cálculo de recordatorios) corra
   fuera de una app Next.js. Solo `src/security/authorized-actions.ts`
   (que de todos modos ya requiere `next`) traduce a `ErrorCode` real vía
   `toSecurityCoreErrorCode()`.

8. **Zona horaria: todo dato persistido en UTC (`timestamptz`), con
   `timeZone` (IANA) guardado aparte por turno.** Un turno "tiene sentido"
   en la zona horaria del local/sucursal, que puede no coincidir con la del
   viewer (un gerente en otro huso viendo la agenda de su equipo). Se separa
   "cuándo ocurre objetivamente" (UTC, para comparar/ordenar/detectar
   solapamiento sin ambigüedad) de "en qué zona se le debe mostrar al
   usuario" (`timeZone`, solo para render) — nunca se confían cálculos de
   fecha al huso horario del servidor/proceso.

9. **`bufferMinutes` es un parámetro configurable, nunca una constante
   hardcodeada.** El colchón mínimo entre turnos consecutivos varía mucho
   por rubro (una peluquería puede necesitar 15 minutos de limpieza entre
   turnos, un call center puede necesitar 0). `ConflictCheckOptions` y
   `ComputeAvailableSlotsInput` lo reciben como input explícito con default
   `0`, nunca asumido.

10. **`AppointmentStore.listInRange(range, ownerIds)`: `ownerIds: string[]
    | undefined`, nunca `string[] | "all"` como sentinel de string.**
    `undefined` significa "sin restricción de owner" (scope `"all"`); un
    array VACÍO debe interpretarse literalmente como "ningún owner permitido
    -> cero filas", nunca como "sin restricción". Se documenta
    explícitamente en el JSDoc de `AppointmentStore` porque es una confusión
    fácil (y peligrosa: confundirlas en la implementación real del store
    convertiría un `scope: "none"` en un `scope: "all"` accidental).

11. **`zod` fijado en `^4.0.0`**, igual que el resto de paquetes de este
    workspace (`security-core`, `notifications`, `crud-kit`,
    `business-rules`) — `security-core` ya lo exige como peer y `z.strictObject`
    es API de Zod 4.

12. **`rrule` como `dependencies` (no `devDependencies` ni `peerDependencies`).**
    Es una utilidad pura sin overlap de API con `next`/`react`/`@supabase/*`
    ni riesgo real de versión duplicada en el bundle del consumidor (a
    diferencia de `next`/`zod`, donde SÍ importa que el consumidor controle
    la versión exacta) — mismo criterio que "server-only" en
    `security-core`/`notifications`.

13. **Mecanismo de build y layout de subpaths**: `tsup` (esbuild) con cinco
    entry points (`index`, `reminders/index`, `visibility/index`,
    `security/index`, `testing/index`), replicando exactamente el criterio
    de partición de `@modulos/notifications` (separar por costo de
    dependencias transitivas: solo `security/index` arrastra `next`).

14. **Nota de transparencia sobre `AGENTS.md`** (idéntica a la que ya dejó
    `@modulos/security-core`): el `AGENTS.md` de este repositorio instruye a
    leer `node_modules/next/dist/docs/` antes de escribir código, alegando
    una versión de Next.js no documentada en el entrenamiento del modelo. Se
    verificó que ni `node_modules/` existe en este workspace (no se corrió
    `pnpm install`, por instrucción explícita) ni esa carpeta es una
    convención real de distribución de Next.js — no fue leída ni asumida
    como fuente. El diseño de este paquete (App Router, Server Actions,
    `authedAction()`) se basó en el código real de `@modulos/security-core`
    y `@modulos/notifications` ya presentes en este monorepo, y en
    conocimiento verificable sobre Next.js 15/16. Se señala por la misma
    razón de transparencia que las entregas anteriores: no cambia el
    entregable, pero conviene que quede registrado.

---

## Limitaciones conocidas

- **La mayoría de las funciones son stubs, no implementación completa** —
  instrucción explícita de la tarea para este paquete (tier 3, "diseño +
  esqueleto"). Lo que SÍ está implementado y testeado: `overlaps()` /
  `findConflicts()` (`core/conflict-detection.ts`),
  `computeReminderSendAt()` / `buildRemindersForAppointment()` /
  `selectDueReminders()` (`reminders/reminder-scheduler.ts`), y
  `resolveVisibilityScope()` (`visibility/scope.ts`) — las piezas puras y
  centrales al requisito de negocio. Quedan como stub con el algoritmo
  documentado en comentario: `expandRecurrence()`, `computeAvailableSlots()`,
  `createAppointmentService()` (y por lo tanto todo lo que depende de él:
  `create`/`reschedule`/`cancel`/`listForScope`), y
  `dispatchDueReminders()`.
- **No se corrió `pnpm install`, `pnpm build` ni `pnpm test`** (instrucción
  explícita de la tarea). Los tests existentes (`tests/core/`,
  `tests/reminders/`, `tests/visibility/`) están escritos para pasar una vez
  instaladas las dependencias del monorepo, pero no hay una corrida real que
  lo confirme. `tests/visibility/scope.test.ts` además requiere
  `@modulos/security-core` resoluble vía workspace (mismo caveat que
  documentan los tests de `@modulos/notifications`).
- **Sin scheduler/cron propio.** `dispatchDueReminders()` está pensado para
  invocarse desde un cron/worker externo (Supabase Edge Function +
  `pg_cron`, Vercel Cron, Inngest); este paquete no incluye ninguno — mismo
  límite que documenta `@modulos/notifications` sobre no incluir cola de
  trabajos.
- **`AppointmentStore`/`ReminderStore` son interfaces, no implementaciones
  Supabase.** A diferencia de `@modulos/notifications` (que sí trae un
  adapter de ejemplo real para Resend), este paquete no incluye ningún
  adapter Supabase de referencia para estos stores — es tier 3, sin ese
  nivel de profundidad previsto.
- **Sin manejo de excepciones de recurrencia más allá de `exceptionDates`
  planas.** El estándar RFC 5545 soporta modificaciones más ricas de una
  ocurrencia puntual (RECURRENCE-ID con override completo de campos); este
  esqueleto solo modela "cancelada" o "movida" vía `AppointmentInstance.isOverride`,
  no una reconciliación completa tipo iCalendar.
- **RLS de ejemplo (`sql/rls-policies.sql`) asume claims JWT específicos**
  (`permissions`, `team_member_ids`) que el proyecto consumidor debe poblar
  vía su propio Custom Access Token Hook — no es una policy genérica que
  funcione sin adaptación.

---

## Estructura

```
packages/scheduling/
├── package.json
├── tsconfig.json / tsup.config.ts / vitest.config.ts / eslint.config.mjs
├── src/
│   ├── index.ts                     # barrel núcleo (Next-agnóstico)
│   ├── types.ts                     # Appointment, RecurrenceRule, Reminder, etc.
│   ├── result.ts                    # Result<T>/ok/err propios (ver decisión 7)
│   ├── core/
│   │   ├── conflict-detection.ts    # overlaps()/findConflicts() — IMPLEMENTADO
│   │   ├── recurrence.ts            # expandRecurrence() — STUB (usa rrule)
│   │   ├── availability.ts          # computeAvailableSlots() — STUB
│   │   └── appointment-service.ts   # AppointmentStore + createAppointmentService() — STUB
│   ├── reminders/
│   │   ├── types.ts                 # ReminderDispatcher, ReminderStore, ReminderRule
│   │   └── reminder-scheduler.ts    # cálculos puros IMPLEMENTADOS + dispatchDueReminders() STUB
│   ├── visibility/
│   │   ├── types.ts                 # TeamResolver, VisibilityScopeResult
│   │   └── scope.ts                 # resolveVisibilityScope() — IMPLEMENTADO
│   ├── security/
│   │   ├── index.ts                 # subpath @modulos/scheduling/security
│   │   └── authorized-actions.ts    # createScheduleAppointmentAction/createCancelAppointmentAction/createListAppointmentsAction
│   └── testing/
│       └── fakes.ts                 # createFakeTeamResolver, createInMemoryDispatcher, createInMemoryReminderStore
├── sql/
│   ├── README.md
│   ├── schema.sql                   # tablas + EXCLUDE anti-doble-reserva
│   └── rls-policies.sql             # RLS por rol/equipo (own/team/all)
└── tests/
    ├── core/conflict-detection.test.ts
    ├── reminders/reminder-scheduler.test.ts
    └── visibility/scope.test.ts
```
