# `@modulos/support-tickets`

Tickets de soporte — interno (ej. IT/RRHH atendiendo empleados) o de cliente
final (mesa de ayuda de cara al cliente) — con **estados**, **prioridad/SLA**
y **asignación a un responsable**.

Este paquete es un **esqueleto inicial**: el diseño (modelo de datos, máquina
de estados, superficie de API) está cerrado y documentado acá, pero la
implementación es un *wiring* parcial, no un CRUD completo contra Supabase.
Ver "Qué está implementado vs. qué es un stub" más abajo.

---

## Qué hace

- Define el **modelo de datos** de un ticket (`Ticket`, `TicketComment`,
  estados, prioridad, canal) — `src/types.ts`.
- Define el **ciclo de vida de estados** (`new → open → in_progress → ... →
  closed`, con `on_hold`, `waiting_on_requester`, `cancelled` y `reopen`
  dentro de una ventana) como una máquina de estados declarativa — `src/state-machine.ts`.
- Define **helpers de SLA** (fechas límite de primera respuesta/resolución
  por prioridad, detección de incumplimiento) — `src/sla.ts`.
- Provee **factories de Server Actions** para asignar, cambiar de estado y
  comentar un ticket, construidas sobre el motor de autorización/auditoría
  de `@modulos/security-core` y el motor de transiciones de
  `@modulos/business-rules` — `src/actions/`.
- Provee una **factory de CRUD base** (crear/leer/listar/actualizar campos
  planos) sobre `@modulos/crud-kit` — `src/crud/`.
- Provee un **wiring opcional** para notificar eventos de ticket
  (asignación, cambio de estado, respuesta pública) vía
  `@modulos/notifications` — `src/notifications/`.

## Qué NO hace (fuera de alcance, a propósito)

- No implementa autenticación, autorización de bajo nivel ni auditoría: los
  reutiliza de `@modulos/security-core`.
- No reimplementa una máquina de estados genérica: la construye sobre
  `@modulos/business-rules`.
- No reimplementa paginación/filtros/orden de un CRUD: los reutiliza de
  `@modulos/crud-kit`.
- No incluye UI (componentes React/Tailwind/Radix) ni rutas de Next.js.
- No incluye un job de escalamiento de SLA (cron que recorra tickets
  vencidos) — expone `isFirstResponseBreached`/`isResolutionBreached` como
  las funciones puras que ese job externo usaría, pero el job en sí (con
  su propio scheduler, ej. un cron de Vercel o un Edge Function de
  Supabase) es responsabilidad del proyecto consumidor.
- No define SLA en horario laboral ("business hours"): calcula sobre
  tiempo de reloj corrido. Ver "Decisiones y supuestos".

---

## Cómo se integra con el resto de `modulos-reutilizables`

`support-tickets` es un paquete de **composición**: no reimplementa nada que
ya resuelva un paquete de infraestructura del monorepo. Depende de:

| Paquete | Para qué lo usa `support-tickets` |
|---|---|
| `@modulos/security-core` | `authedAction()` (autorización + auditoría + validación de cada Server Action), `Subject`/`ActionRef`. Las acciones de este paquete usan los `ActionRef` `"tickets.assign"`, `"tickets.update_status"`, `"tickets.resolve"`, `"tickets.close"`, `"tickets.reopen"`, `"tickets.cancel"`, `"tickets.comment"` — el proyecto consumidor debe darles permisos vía `subject.permissions`/roles y, si necesita ABAC (ej. "un agente solo puede tocar tickets de su propio equipo"), registrar una `PolicyFn` con `registerPolicy()` para cada uno. |
| `@modulos/business-rules` | `defineStateMachine()` para `ticketStatusMachine` (`src/state-machine.ts`) y `createTransitionAction()` para envolver cada transición de estado como Server Action (`src/actions/change-status.ts`). |
| `@modulos/crud-kit` | `createCrudResource()` para el CRUD de campos planos del ticket (`src/crud/tickets-resource.ts`) — **sin** `status` ni `assigneeId`, que solo se mutan vía las acciones dedicadas de arriba. |
| `@modulos/notifications` (**opcional**) | Wiring para avisar al responsable/requester de eventos relevantes (`src/notifications/`). Es el único peer marcado `optional` en `package.json`: un proyecto que no quiera notificaciones puede omitirlo por completo sin que el resto del paquete se vea afectado. |

### Instalación (dentro del monorepo, `pnpm` workspaces)

```jsonc
// apps/tu-app/package.json
{
  "dependencies": {
    "@modulos/support-tickets": "workspace:*",
    "@modulos/security-core": "workspace:*",
    "@modulos/business-rules": "workspace:*",
    "@modulos/crud-kit": "workspace:*",
    "@modulos/notifications": "workspace:*",
    "next": "^15.2.3",
    "@supabase/supabase-js": "^2.45.0",
    "zod": "^4.0.0"
  }
}
```

Como dependencia de git (fuera de este monorepo): apuntar a la ruta del
paquete dentro del repo (`"@modulos/support-tickets": "git+https://.../modulos-reutilizables.git#path:packages/support-tickets"`,
sintaxis exacta según el gestor de paquetes) y declarar los mismos peers de
la tabla de arriba en el proyecto consumidor.

### 1. Tabla Postgres/Supabase de referencia (no incluida como SQL ejecutable)

Este paquete **no** incluye migraciones SQL (a diferencia de
`security-core`, que sí trae `sql/` porque su esquema de auditoría es
transversal a todo proyecto). El esquema de `tickets` es lo bastante
específico de cada negocio (columnas propias, RLS propia) como para no
fijarlo acá — pero para que `createTicketsCrudResource()` funcione tal cual
está escrito, la tabla `tickets` debería tener, como mínimo:

```
id                          uuid primary key default gen_random_uuid()
org_id                       uuid null
channel                      text not null           -- 'internal' | 'customer'
subject                      text not null
description                  text not null
status                       text not null default 'new'
priority                     text not null default 'medium'
category                      text null
tags                          text[] not null default '{}'
requester                     jsonb not null          -- { subjectId, displayName, email }
assignee_id                   uuid null
team_id                       uuid null
sla_first_response_due_at     timestamptz null
sla_resolution_due_at         timestamptz null
first_responded_at            timestamptz null
resolved_at                    timestamptz null
closed_at                      timestamptz null
created_at                     timestamptz not null default now()
updated_at                     timestamptz not null default now()
```

y una tabla `ticket_comments` (`id`, `ticket_id`, `author_id`, `visibility`,
`body`, `created_at`). RLS real (quién puede `SELECT`/`UPDATE` cada fila)
queda 100% del lado del proyecto consumidor, igual que en `crud-kit`: este
paquete nunca asume que RLS por sí sola alcanza como frontera de
autorización (esa frontera es `authedAction()`/`can()`).

### 2. Poblar permisos y policies de autorización

```ts
// instrumentation.ts o un módulo importado una sola vez al boot
import { registerPolicy } from "@modulos/security-core";

// Ejemplo ABAC: un agente solo puede actuar sobre tickets de su propio equipo,
// salvo que tenga el permiso "tickets.manage_all" (ej. rol supervisor).
registerPolicy<{ teamId: string | null }>("tickets.update_status", (subject, _action, resource) => {
  if (subject.permissions.includes("tickets.manage_all")) return true;
  return resource.teamId !== null && subject.roles.includes(`team:${resource.teamId}`);
});
```

Si no hace falta granularidad fina para alguna acción (ej. "tickets.comment"
alcanza con el permiso base), **no registrés nada**: RBAC puro con
`subject.permissions` es suficiente.

### 3. CRUD base de campos planos

```ts
import { createTicketsCrudResource } from "@modulos/support-tickets/crud";
import { createSupabaseServerClient } from "@modulos/security-core/auth";

export const ticketsResource = createTicketsCrudResource({
  table: "tickets",
  getSupabase: () => createSupabaseServerClient(),
  loadResource: async (id, ctx) => {
    const { data } = await ctx.supabase
      .from("tickets")
      .select("id, status, assignee_id, closed_at, team_id")
      .eq("id", id)
      .maybeSingle();
    return data
      ? { id: data.id, status: data.status, assigneeId: data.assignee_id, closedAt: data.closed_at, teamId: data.team_id }
      : undefined;
  },
  applyFilter: (qb, filter) => {
    let q = qb;
    if (filter.status) q = q.eq("status", filter.status);
    if (filter.priority) q = q.eq("priority", filter.priority);
    if (filter.channel) q = q.eq("channel", filter.channel);
    if (filter.assigneeId) q = q.eq("assignee_id", filter.assigneeId);
    if (filter.teamId) q = q.eq("team_id", filter.teamId);
    if (filter.orgId) q = q.eq("org_id", filter.orgId);
    return q;
  },
});

export const createTicket = ticketsResource.create;
export const listTickets = ticketsResource.list;
export const getTicket = ticketsResource.get;
export const updateTicket = ticketsResource.update; // NUNCA muta status/assigneeId
```

### 4. Asignar, cambiar de estado y comentar

```ts
"use server";
import { createAssignTicketAction, createChangeTicketStatusAction, createAddTicketCommentAction } from "@modulos/support-tickets/actions";

export const assignTicket = createAssignTicketAction({
  loadResource: async (input) => db.tickets.findById(input.ticketId),
  persist: async (input, ticket) => db.tickets.assign(ticket.id, input.assigneeId),
});

export const startWork = createChangeTicketStatusAction("start_work", {
  loadResource: async (input) => db.tickets.findById(input.ticketId),
  persist: async (input, ticket, to) => db.tickets.setStatus(ticket.id, to),
});

export const resolveTicket = createChangeTicketStatusAction("resolve", {
  loadResource: async (input) => db.tickets.findById(input.ticketId),
  persist: async (input, ticket, to) => db.tickets.setStatus(ticket.id, to, { resolvedAt: new Date() }),
});

export const addComment = createAddTicketCommentAction({
  loadResource: async (input) => db.tickets.findById(input.ticketId),
  persist: async (input, ticket, subject) => db.ticketComments.insert({ ticketId: ticket.id, authorId: subject.id, ...input }),
});
```

Cada `createChangeTicketStatusAction(transitionName, ...)` es **una acción
por transición** (`"start_work"`, `"resolve"`, `"close"`, `"cancel"`, etc.)
— nunca una acción genérica "poner el ticket en el estado X que mande el
cliente": el estado destino siempre lo resuelve `ticketStatusMachine` a
partir del nombre de la transición y el estado actual, nunca el input del
request (mismo principio que documenta `@modulos/business-rules`).

### 5. SLA al crear un ticket

```ts
import { computeSlaDueDates } from "@modulos/support-tickets";

const { slaFirstResponseDueAt, slaResolutionDueAt } = computeSlaDueDates(input.priority, new Date());
```

### 6. Notificaciones (opcional)

```ts
import { createTicketNotificationHooks } from "@modulos/support-tickets/notifications";
import { createNotificationService } from "@modulos/notifications";

const hooks = createTicketNotificationHooks(notificationService, {
  assigned: "ticket-assigned",
  statusChanged: "ticket-status-changed",
  publicReply: "ticket-public-reply",
});
```

---

## Estructura

```
src/
  types.ts            Ticket, TicketComment, estados/prioridad/canal, inputs, filtro
  state-machine.ts     ticketStatusMachine (defineStateMachine de business-rules)
  sla.ts               DEFAULT_SLA_POLICY, computeSlaDueDates, *Breached()
  actions/             Server Actions: assign / change-status / add-comment
  crud/                createTicketsCrudResource() sobre @modulos/crud-kit
  notifications/       wiring opcional con @modulos/notifications
  testing/             fakes (createFakeTicket, createFakeTicketComment) — excluido del barrel raíz
tests/                 tests unitarios de state-machine.ts y sla.ts (lógica pura)
```

Subpaths (`./actions`, `./crud`, `./notifications`, `./testing`), igual
criterio que `@modulos/security-core`: cada uno arrastra dependencias
distintas (Next para `/actions`; `@supabase/supabase-js` para `/crud`;
`@modulos/notifications` — opcional — para `/notifications`), así que
segmentar evita que un consumidor que solo necesita tipos/máquina de
estados tenga que resolver todas las dependencias transitivas.

## Qué está implementado vs. qué es un stub

Dado que este paquete es de menor prioridad para esta entrega, no todo el
código tiene el mismo nivel de terminación:

- **Implementado en firme** (lógica pura, sin I/O, testeada en `tests/`):
  `types.ts`, `state-machine.ts` (incluyendo los guards de `assign`,
  `cancel` y `reopen`), `sla.ts` completo.
- **Wiring real pero incompleto** (compila y compone correctamente los
  paquetes de infraestructura, pero requiere que el consumidor complete las
  costuras marcadas): `src/actions/*.ts` (`loadResource`/`persist` son
  siempre del consumidor, ver comentarios en cada archivo) y
  `src/crud/tickets-resource.ts` (`table`/`getSupabase`/`loadResource`/
  `applyFilter` son siempre del consumidor).
- **Stub explícito que lanza si se llama sin completar**:
  `src/notifications/index.ts` (`createTicketNotificationHooks`) — cada
  método lanza un `Error` con un mensaje explicando qué falta, en vez de
  fallar en silencio o devolver datos falsos.

Ninguna función stub devuelve datos inventados ni queda como comentario
vacío tipo `// TODO`: donde no hay una implementación real, hay un `throw`
explícito (ver `notifications/index.ts`) o un tipo/campo que el consumidor
está forzado por TypeScript a completar (ver `TicketsCrudResourceConfig`,
`*Deps` de cada acción).

---

## Decisiones y supuestos

Este encargo es de prioridad baja ("esqueleto inicial, no implementación
completa"); donde una decisión de diseño no estaba fijada por el pedido, se
tomó la opción más segura/estándar por defecto, documentada acá.

1. **Estados elegidos**: `new → open → in_progress ⇄ waiting_on_requester
   / on_hold → resolved → closed`, más `cancelled` (terminal, sin pasar por
   `resolved`) y `reopen` (`resolved`/`closed` → `in_progress`). Esta forma
   — "resuelto" como paso intermedio antes de "cerrado", separado de
   "cancelado" — es la convención más común en herramientas de mesa de
   ayuda (Zendesk, Freshdesk, Jira Service Management) y coincide con lo
   citado en las fuentes de esta investigación: los flujos de ticket
   típicos mueven el ticket de *New* a *Open/Pending* y lo cierran según
   reglas de SLA, con visibilidad para agente y cliente en cada paso. Se
   agregaron `on_hold` (pausa interna) y `waiting_on_requester` (pausa que
   sí depende de un tercero) como dos estados separados — no uno solo —
   porque el reloj de SLA de resolución típicamente debería congelarse
   distinto según de quién depende la espera; este paquete no implementa
   esa congelación (ver punto 4), pero el modelo de datos ya la deja
   representable.
2. **Prioridad nominal (`urgent|high|medium|low`), no `P1..P5`**: es la
   convención dominante en herramientas de soporte SaaS orientadas a
   equipos chicos/medianos (el contexto de stack declarado: Next.js +
   Supabase, no un ITSM enterprise), y evita la ambigüedad real que existe
   entre distintas herramientas sobre si "P1" es la máxima o la mínima
   urgencia. Confirmado por las fuentes citadas abajo: la práctica estándar
   de SLA de mesas de ayuda define objetivos de primera respuesta y
   resolución **por prioridad**, con prioridades nominales o P1-P5 según la
   herramienta.
3. **SLA por defecto en tiempo de reloj corrido (24/7), no horario
   laboral**: la opción más simple y predecible sin conocer el calendario
   real del negocio consumidor (zona horaria, feriados, turnos). Un
   proyecto con SLA en horario laboral debe envolver `computeSlaDueDates`
   con su propia librería de calendario de negocio (ej. sumar horas
   hábiles) — no es algo que este paquete pueda asumir de forma segura por
   defecto.
4. **No hay "pausa del reloj de SLA"** durante `waiting_on_requester`/
   `on_hold`: `slaResolutionDueAt` se calcula una única vez al crear el
   ticket y no se recalcula al entrar/salir de esos estados. Es una
   simplificación deliberada del alcance de este esqueleto — un proyecto
   real de mesa de ayuda con SLA contractual normalmente sí pausa el
   reloj durante la espera del cliente (ver fuentes: el cómputo de SLA está
   directamente ligado a las transiciones de status). Queda documentado
   como limitación conocida, no implementado, para no fingir una precisión
   de SLA que este paquete no tiene.
5. **`assign` (primera asignación) SÍ es una transición de estado
   (`new → open`); reasignar un ticket ya asignado NO lo es** — es una
   `authedAction` plana que solo toca `assigneeId`. Alternativa
   descartada: modelar cada asignación como una transición (con un
   self-loop `open → open`), pero `defineStateMachine()` de
   `business-rules` no distingue "mismo estado, distinto assignee" como
   caso de guard sin ensuciar el modelo con self-loops artificiales para
   cada estado activo. Se prefirió una acción separada, más simple y más
   honesta sobre qué es realmente un cambio de estado y qué no.
6. **`requester` puede no tener cuenta (`subjectId: null`)**: soporte
   explícito para tickets creados por un cliente externo sin login (ej. un
   email entrante a un buzón de soporte, o un formulario público). Es la
   opción más flexible y más segura por defecto: forzar `subjectId`
   obligatorio excluiría el caso de uso "cliente final sin cuenta" que el
   pedido menciona explícitamente ("tickets de... cliente final").
7. **Visibilidad de comentarios (`public`/`internal`) modelada en el
   dato, pero el filtrado real NO es responsabilidad de este paquete**: la
   query/RLS que arma la vista del portal de cliente debe excluir
   `visibility = 'internal'` explícitamente. Documentado como limitación
   conocida (ver sección propia abajo) en vez de resuelto, porque depende
   de cómo el proyecto consumidor arma esa vista (crud-kit genérico vs. una
   query a medida).
8. **`remove` no está expuesto por `createTicketsCrudResource()`** (el
   objeto devuelto por `createCrudResource` sí lo trae, pero el README no
   lo documenta como parte del flujo recomendado): borrar un ticket
   (hard-delete) vs. archivarlo (soft-delete, ej. `status: "cancelled"`) es
   una decisión de producto/compliance del consumidor (ej. retención de
   tickets de cliente por motivos legales) que este paquete no puede tomar
   por defecto de forma segura.
9. **Siete `ActionRef` distintos** (`tickets.assign`,
   `tickets.update_status`, `tickets.resolve`, `tickets.close`,
   `tickets.reopen`, `tickets.cancel`, `tickets.comment`) en vez de uno
   solo `tickets.manage`: permite que un proyecto le dé a un rol "agente
   junior" permiso para comentar y mover a `in_progress`/`waiting_on_requester`
   pero NO para cerrar o cancelar (acciones que muchas mesas de ayuda
   reservan a un rol "agente senior"/"supervisor"), sin tener que modelar
   esa distinción vía guards de negocio en vez de autorización (que sería
   mezclar ambas capas, algo que `business-rules` señala explícitamente
   como error a evitar en su propio README).
10. **No se corrió `pnpm install`, no se compiló (`tsup`) ni se ejecutó
    `vitest`** como parte de esta entrega, por instrucción explícita de la
    tarea. El código fue escrito para ser compilable e importar
    correctamente contra la forma real de `@modulos/security-core`,
    `@modulos/business-rules` y `@modulos/crud-kit` ya presentes en este
    monorepo (se leyeron sus fuentes reales, no se asumieron firmas), pero
    no hay una corrida real que lo confirme.
11. **Nota de transparencia sobre `AGENTS.md`**: el `AGENTS.md` de este
    repositorio instruye a leer `node_modules/next/dist/docs/` antes de
    escribir código, alegando una versión de Next.js no documentada en el
    entrenamiento del modelo. Esa carpeta no es una convención real de
    distribución de Next.js (no empaqueta su documentación ahí) y no fue
    leída ni asumida como fuente — mismo señalamiento que ya hace el README
    de `security-core` en este monorepo, por la misma razón de
    transparencia.

### Fuentes de mejores prácticas consultadas

- Sparrowdesk — [11 Proven ticket handling best practices for faster support](https://www.sparrowdesk.com/blogs/ticket-handling-best-practices):
  workflows de status (New → Open/Pending → Closed), enrutamiento/asignación
  automática por tipo de issue, tier de cliente y balance de carga, y
  alertas de escalamiento antes de incumplir SLA.
- Jitbit — [Helpdesk Ticket Priority Levels: P1–P5 Explained](https://www.jitbit.com/news/helpdesk-ticket-priority-levels/)
  y [Help Desk SLA: 3 Free Templates + Best Practices](https://www.jitbit.com/helpdesk/sla/):
  confirman la convención de prioridad nominal/P1-P5 y que los objetivos de
  primera respuesta/resolución del SLA varían por prioridad, y que cambiar
  la prioridad de un ticket cambia su SLA aplicable.

---

## Limitaciones conocidas

- **No hay job de escalamiento/alertas de SLA incluido**: `isFirstResponseBreached`/
  `isResolutionBreached` son funciones puras; recorrer la tabla de tickets
  periódicamente y disparar una notificación/escalamiento es responsabilidad
  del proyecto consumidor (ej. un cron externo).
- **El reloj de SLA no se pausa** durante `on_hold`/`waiting_on_requester`
  (ver decisión 4).
- **El filtrado de comentarios `internal` fuera de la vista del requester
  no lo garantiza este paquete** (ver decisión 7) — es responsabilidad de
  la query/RLS del proyecto consumidor.
- **No incluye SQL de migración** (a diferencia de `security-core`): el
  esquema de referencia de la sección "Tabla Postgres/Supabase" es
  documentación, no un archivo ejecutable.
- **No se corrió `pnpm install`/build/test** — ver decisión 10.
- Este paquete fue generado como parte de un proceso automatizado de
  investigación + construcción; no reemplaza una revisión humana de
  producto/seguridad antes de usarse contra datos reales de un cliente.
