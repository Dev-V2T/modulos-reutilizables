# `@modulos/crud-kit`

Factory de recursos CRUD (`create`/`list`/`get`/`update`/`remove`) construido
**sobre** `@modulos/security-core`, no al lado ni en reemplazo suyo. Cubre el
80% repetitivo de un CRUD simple — armar el `authedAction`, paginar, ordenar
y filtrar de forma segura — para que un módulo de negocio nuevo (`clientes`,
`proyectos`, `tickets`, ...) no tenga que reescribirlo a mano cada vez.

No reemplaza `security-core`, ni las policies ABAC (`registerPolicy`), ni
RLS en Postgres: sigue habiendo un `policies.ts` por módulo, igual que hoy.
`crud-kit` únicamente estandariza el envoltorio.

---

## Instalación

Dentro de este monorepo (`pnpm` workspaces):

```jsonc
// apps/tu-app/package.json
{
  "dependencies": {
    "@modulos/crud-kit": "workspace:*",
    "@modulos/security-core": "workspace:*",
    "next": "^15.2.3",
    "@supabase/ssr": "^0.5.1",
    "@supabase/supabase-js": "^2.45.0",
    "zod": "^4.0.0"
  }
}
```

`crud-kit` declara `@modulos/security-core`, `@supabase/supabase-js` y `zod`
como **peerDependencies** (no las empaqueta ni las reimplementa): la app
consumidora comparte exactamente la misma instancia de `security-core` que
usa el resto del proyecto (mismos tipos `Subject`/`Result`/`ActionRef`, mismo
`can()`/`authedAction()`, mismo registry de policies). `next` no aparece como
peer directa de `crud-kit` porque nunca se importa acá — pero es un
requisito **transitivo real**: `@modulos/security-core` importa
`next/headers`/`next/navigation` a nivel de módulo, así que cualquier app que
use `crud-kit` ya necesita tener `next` instalado (lo necesita para poder
usar `security-core`, del que `crud-kit` depende).

Si `crud-kit` viviera en otro repo: `"@modulos/crud-kit": "github:tu-org/crud-kit#v0.1.0"`.

---

## Ejemplo de uso: crear un módulo de negocio nuevo (`clientes`)

### 1. `schema.ts` — Zod `.strict()`, responsabilidad del módulo

```ts
// src/modules/clientes/schema.ts
import { z } from "zod";

export const createClienteSchema = z.strictObject({
  nombre: z.string().min(1),
  empresa_propietaria_id: z.uuid(),
});

export const updateClienteSchema = z.strictObject({
  id: z.uuid(),
  nombre: z.string().min(1).optional(),
});

export const filterClienteSchema = z.strictObject({
  nombre: z.string().optional(),
});
```

Notá lo que **no** está: `estado`, `creado_por`, cualquier campo gobernado
por la base. Si no está en el schema, nunca llega al `handler` — ese es el
mecanismo anti mass-assignment, y es 100% responsabilidad de este archivo,
no de `crud-kit` (ver §"Decisiones y supuestos").

### 2. `policies.ts` — ABAC, igual que sin crud-kit

```ts
// src/modules/clientes/policies.ts
import { registerPolicy } from "@modulos/security-core";

type ClienteResource = { id: string; empresa_propietaria_id: string };

registerPolicy<ClienteResource | undefined>("cliente:update", (subject, _action, resource) => {
  // `resource === undefined` es el caso `list`: esta misma acción
  // ("cliente:read", en ese caso) también se evalúa para list() sin un
  // recurso puntual — ver §"Decisiones y supuestos" sobre la acción
  // compartida entre list/get.
  if (resource === undefined) return true; // la fila real la filtra RLS
  return resource.empresa_propietaria_id === subject.roles
    .find((r) => r.startsWith("tenant:"))
    ?.slice("tenant:".length);
});

registerPolicy<ClienteResource | undefined>("cliente:delete", (subject, action, resource) =>
  // reutilizando la misma PolicyFn de arriba si aplica la misma regla...
  resource === undefined ? true : resource.empresa_propietaria_id === subject.roles
    .find((r) => r.startsWith("tenant:"))
    ?.slice("tenant:".length)
);
```

### 3. `queries.ts` — obtención del cliente Supabase y del recurso ABAC

```ts
// src/modules/clientes/queries.ts
import "server-only";
import { createSupabaseServerClient } from "@modulos/security-core/auth";
import type { Subject } from "@modulos/security-core";

/** Costura que le pasamos a crud-kit: nunca crea el cliente por su cuenta. */
export async function getSupabaseForSubject(_subject: Subject) {
  return createSupabaseServerClient();
}
```

### 4. `actions.ts` — el factory

```ts
// src/modules/clientes/actions.ts
"use server";
import "server-only";
import type { z } from "zod";
import { createCrudResource } from "@modulos/crud-kit";
import "./policies"; // registra las PolicyFn ANTES de que actions.ts se use
import { createClienteSchema, updateClienteSchema, filterClienteSchema } from "./schema";
import { getSupabaseForSubject } from "./queries";

type ClienteResource = { id: string; empresa_propietaria_id: string };
type ClienteDto = {
  id: string;
  nombre: string;
  empresa_propietaria_id: string;
  created_at: string;
};

const crud = createCrudResource<
  z.infer<typeof createClienteSchema>,
  z.infer<typeof updateClienteSchema>,
  ClienteDto,
  ClienteResource,
  z.infer<typeof filterClienteSchema>
>({
  resource: "cliente",
  table: "clientes",
  dto: ["id", "nombre", "empresa_propietaria_id", "created_at"],
  resourceColumns: ["id", "empresa_propietaria_id"],
  schemas: {
    create: createClienteSchema,
    update: updateClienteSchema,
    filter: filterClienteSchema,
  },
  sortPresets: {
    recientes: { column: "created_at", dir: "desc", cursorKey: ["created_at", "id"] },
    nombre_asc: { column: "nombre", dir: "asc", cursorKey: ["nombre", "id"] },
  },
  defaultSort: "recientes",
  getSupabase: getSupabaseForSubject,
  loadResource: async (id, ctx) => {
    const { data } = await ctx.supabase
      .from("clientes")
      .select("id,empresa_propietaria_id")
      .eq("id", id)
      .maybeSingle();
    return data ?? undefined;
  },
  applyFilter: (qb, filter) => (filter.nombre ? qb.ilike("nombre", `%${filter.nombre}%`) : qb),
});

export const crearCliente = (i: unknown) => crud.create(i);
export const listarClientes = (i: unknown) => crud.list(i);
export const obtenerCliente = (i: unknown) => crud.get(i);
export const actualizarCliente = (i: unknown) => crud.update(i);
export const eliminarCliente = (i: unknown) => crud.remove(i);
```

`crearCliente`/`listarClientes`/etc. son Server Actions `Result<T>` normales:
misma forma que cualquier acción hecha a mano con `authedAction` de
`security-core`. El componente cliente las llama exactamente igual (ver
`core/ui/use-action.ts` del template de referencia).

### Lo que NO entra acá (y sigue escribiéndose a mano)

Transiciones de estado (`aprobar`/`archivar`), DTOs con joins/agregaciones,
invariantes que cruzan más de una fila, o cualquier acción con
`requireMfa`: para eso seguís usando `authedAction` de `security-core`
**directamente**, sin pasar por `crud-kit` — es la misma frontera que
documenta el resto del ecosistema (`business-rules` es donde va la lógica de
negocio real; `crud-kit` es solo el 80% aburrido).

---

## Paginación

- **`mode: "cursor"`** (recomendado, default conceptual): keyset sobre el
  par `cursorKey` del preset de orden. Requiere un índice compuesto
  `(cursorKey[0], cursorKey[1])` en Postgres para que sea rápido a
  cualquier profundidad. Devuelve `{ items, nextCursor, hasMore }`.
- **`mode: "offset"`**: para paneles admin que necesitan número de página
  real. `pageSize.max` (default 100) es un tope duro — ni un cliente que
  pida `pageSize: 999999` puede forzar un `OFFSET` gigante.

El cliente **nunca** elige una columna de orden: elige la *key* de un
`sortPreset` definido por el módulo (`"recientes"`, `"nombre_asc"`), validada
con `z.enum` contra las keys declaradas. El filtro tampoco es un
`{campo: valor}` genérico: `applyFilter` es código TypeScript del módulo que
llama `.eq()/.ilike()/.gte()` con nombres de columna fijos en el código
fuente, revisado en PR — nunca un mapeo automático campo→columna.

---

## Decisiones y supuestos

Esta sección documenta cada punto donde el documento de diseño original
dejaba una decisión abierta, o donde la **API real** de
`@modulos/security-core` en este workspace obligó a ajustar el diseño. Se
tomó siempre la opción más segura por defecto.

1. **`ActionRef` es un string plano, no `{resource, name}`.** La
   `security-core` real de este workspace tipa `ActionRef = string` y
   `can()` hace `subject.permissions.includes(action)` literal. Por eso las
   acciones de `crud-kit` son `"<resource>:create"`, `"<resource>:read"`,
   `"<resource>:update"`, `"<resource>:delete"` — deben coincidir
   exactamente con los strings que el Custom Access Token Hook de Supabase
   pone en `subject.permissions`.

2. **`list` y `get` comparten la acción `"<resource>:read"`.** Es una
   decisión explícita (documentada también en el diseño original), pero
   tiene una consecuencia concreta: una `PolicyFn` registrada para
   `"<resource>:read"` se evalúa TANTO para `get()` (con `resource` real,
   cargado por `loadResource`) COMO para `list()` (con `resource ===
   undefined`, porque una colección no tiene un recurso puntual). **Toda
   PolicyFn de `read` debe manejar explícitamente el caso `resource ===
   undefined`** (ver el ejemplo de `policies.ts` arriba). El límite real de
   qué filas ve un `list()` sigue siendo RLS — `can()` acá es un gate grueso
   de "¿puede este subject listar/leer este recurso en general?", no un
   filtro fila por fila.

3. **`authedAction()` no recibe un cliente Supabase en `ctx`.** La firma
   real es `handler(input, resource, subject)` y
   `loadResource(input, subject)` — sin ningún `supabase` inyectado (a
   diferencia de una versión anterior/de referencia que sí lo hacía). Por
   eso `crud-kit` agrega su propia costura: `getSupabase(subject)`, que el
   módulo consumidor provee (normalmente cerrando sobre
   `createSupabaseServerClient()` de `@modulos/security-core/auth`, o un
   cliente con rol de servicio si la entidad lo requiere). `crud-kit`
   **nunca crea un cliente Supabase por su cuenta** ni sabe nada de
   cookies/`next/headers` — eso es 100% del módulo (o de
   `security-core/auth`, no de acá).

4. **La auditoría NO es opt-in: siempre ocurre.** `authedAction()` audita
   TODAS las invocaciones (fire-and-forget, nunca bloquea, nunca cambia el
   `Result`), con `action` = el mismo `"<resource>:<verbo>"` autorizado. El
   campo `audit` de `createCrudResource` no activa/desactiva auditoría —
   solo **enriquece** la metadata por defecto (que ya incluye `{ id }` en
   `get`/`update`/`delete`, y `{ id: <id creado> }` en `create`) con lo que
   el módulo quiera agregar. Esto es una garantía más fuerte que la del
   diseño original (donde `audit` era enteramente opcional).

5. **Paginación keyset sin `.or()` ni strings de filtro crudo.** La
   condición compuesta "`col1 > val1` OR (`col1 = val1` AND `col2 > val2`)"
   (o su espejo para `dir: "desc"`) se descompone en **dos** queries
   encadenadas con `.eq()/.gt()/.lt()` puros — nunca con `.or()`/`.filter()`
   de PostgREST, que aceptan un string donde los *valores* (no las
   columnas) viajan embebidos sin el mismo nivel de parametrización que
   `.eq()/.gt()/.lt()`:
   1. `queryTie`: agota primero las filas empatadas en `col1` (mismo valor
      que la última fila de la página anterior), desempatadas por `col2`.
   2. `queryRest`: si `queryTie` no llenó la página, completa con filas
      estrictamente posteriores en `col1`.
   Cada tramo pide `limit + 1` para saber si hay más sin un `COUNT(*)`
   aparte. Ver `src/pagination/cursor.ts` (`paginateKeyset`) y sus tests.

6. **`update`/`remove` verifican que la mutación afectó una fila real.**
   En vez de asumir éxito solo porque Postgres no devolvió `error` (como sí
   hace una implementación ingenua de referencia), `crud-kit` usa
   `.select(...).maybeSingle()` sobre el propio `UPDATE`/`DELETE` y
   responde `NOT_FOUND` si no vino ninguna fila — cubre el caso de una fila
   silenciosamente filtrada por RLS entre el chequeo ABAC
   (`loadResource`) y la mutación real (ver el test dedicado en
   `tests/crud-resource.test.ts`, que simula exactamente esa carrera).

7. **`resourceColumns` es documentación/contrato, no algo que `crud-kit`
   consuma.** `loadResource` es 100% código del módulo (igual que
   `applyFilter`): `crud-kit` solo valida que `resourceColumns` no venga
   vacío, como recordatorio de qué columnas mínimas necesita esa query para
   evaluar la ABAC — no arma esa query por vos.

8. **`applyFilter` y `schemas.filter` se validan como par obligatorio.**
   Proveer uno sin el otro es casi siempre un error de configuración
   (`applyFilter` sin schema nunca recibiría datos parseados; un schema de
   filtro sin `applyFilter` se parsea pero nunca se aplica a la query,
   dando una falsa sensación de que el filtro funciona) — `crud-kit` lo
   rechaza en construcción del recurso, no en runtime.

9. **`dto` nunca acepta `"*"`, vacío, ni columnas duplicadas** — validado en
   construcción (`buildSelect`), no en cada request. Se recomienda (no se
   fuerza con una excepción) incluir `"id"` en `dto`, porque buena parte de
   la metadata de auditoría por defecto y del flujo de UI típico lo asume.

10. **Id por defecto asume UUID.** `schemas.id` por defecto es
    `z.strictObject({ id: z.uuid() })`. Si tu tabla usa otro tipo de clave
    primaria (bigint autoincremental, ULID, etc.), pasá tu propio
    `schemas.id` — es completamente overrideable.

11. **`zod` se fija en `^4.0.0`, no `"^3 || ^4"`.** `@modulos/security-core`
    de este workspace ya requiere `zod ^4.0.0` como peer; `crud-kit`
    comparte esa misma instancia (workspace pnpm), así que soportar `zod@3`
    en paralelo sería una combinación nunca ejercitada en la práctica y una
    fuente de bugs sutiles (`z.strictObject`/`z.uuid()` top-level son API de
    Zod 4).

12. **Runtime Node, no Edge, en v0.1.** El cursor se codifica con
    `Buffer.from(...).toString("base64url")` — requiere el runtime Node de
    Next.js (`export const runtime = "nodejs"`, que además es el default).
    No se soporta el Edge Runtime en esta versión.

13. **`pageSize` por defecto: `{ default: 20, max: 100 }`.** Mismo default
    que `paginationSchema` de `security-core/validation` — no hay razón
    para que difieran dentro del mismo ecosistema.

14. **Alcance deliberadamente acotado (mismo criterio que el diseño
    original).** Entra en `crud-kit`: create/list/get/update/remove
    "aburridos", sin joins en el DTO, sin campos calculados, sin máquina de
    estados. No entra: acciones con transición de estado, DTOs que
    necesitan agregaciones/joins, invariantes que cruzan más de una fila,
    o cualquier acción con `requireMfa`/`mfaFreshnessMs`. Si para configurar
    `createCrudResource` para una entidad necesitás más de un par de
    callbacks para que haga lo que querés, es señal de que esa entidad
    debería tener su propio `actions.ts` a mano sobre `security-core`, no
    forzarla dentro de `crud-kit`.

15. **Hallazgo (no de `crud-kit`, de `security-core` compilado): el
    registry de policies puede no compartirse entre `@modulos/security-core`
    y `@modulos/security-core/testing`.** Verificando este paquete contra
    un build real de `security-core` (`tsup`, con `splitting: false` y un
    `entry` por subpath) se observó que `resetPolicyRegistry()` (subpath
    `/testing`) puede terminar limpiando una instancia del registry de
    policies DISTINTA de la que usan `registerPolicy()`/`can()` (subpath
    raíz), porque cada entry point se bundlea de forma independiente y
    `authz/registry.ts` (el módulo con el `Map` singleton) se inlinea por
    separado en cada bundle. El efecto práctico: un test que llama
    `resetPolicyRegistry()` en `beforeEach` puede seguir viendo
    `"Ya existe una policy registrada para la acción ..."` en el segundo
    test que registra la misma acción. La suite de `crud-kit` NO depende de
    que ese reset funcione: cada test que registra una `PolicyFn` usa un
    `resource` (namespace de permisos) único (ver `setup()` en
    `tests/crud-resource.test.ts`), así que la aislación entre tests no
    depende de esa limpieza. Esto es un hallazgo para reportar/arreglar en
    `security-core` (candidatos: `splitting: true` para esos dos entry
    points, o extraer `authz/registry.ts` a un chunk compartido), no algo
    que `crud-kit` pueda o deba parchear desde afuera.

16. **Correr los tests requiere el monorepo instalado y `security-core`
    buildeado.** Los tests de este paquete importan
    `@modulos/security-core` y `@modulos/security-core/testing` vía
    resolución de workspace (`workspace:*`), y mockean `next/headers` /
    `next/navigation` exactamente como lo hace la propia test suite de
    `security-core` (`authedAction()` los importa a nivel de módulo). Este
    build no ejecutó `pnpm install` ni `pnpm build` (instrucción explícita
    de la tarea): para correr `pnpm --filter @modulos/crud-kit test` hace
    falta primero `pnpm install` en la raíz del monorepo y
    `pnpm --filter @modulos/security-core build` (o que `security-core`
    quede resoluble via su `dist/` ya buildeado).

### Auditoría de seguridad — hallazgos pendientes de revisión humana

Ronda de auditoría (2026-07-14) sobre `crud-kit`: **no se reportaron
hallazgos de severidad CRÍTICA ni ALTA** — por lo tanto esta ronda no
requirió ningún cambio correctivo de código. Se reportaron dos hallazgos de
severidad MEDIA y MEDIA-BAJA, que documentamos acá tal como indica el
proceso (código solo para crítico/alto; medio/bajo queda documentado,
pendiente de revisión humana, sin tocar el código de esta ronda para no
introducir un cambio de comportamiento no solicitado ni verificado contra
consumidores reales del paquete):

17. **[MEDIA — pendiente de revisión humana] Sin allowlist estructural para
    `applyFilter`/`schemas.filter`: el factory no impide reintroducir el
    mapeo genérico campo→columna que el propio diseño dice evitar.**
    Ubicación: `src/types.ts` (tipo de `applyFilter`, `TFilter` totalmente
    genérico, `SupabaseQueryBuilder = any`) y `src/crud-resource.ts:83-94`
    (la única validación de construcción es que `applyFilter` y
    `schemas.filter` vengan en par — nunca inspecciona **qué hace**
    `applyFilter` con `filter`). A diferencia de `sortPresets` (forzado por
    el factory vía `assertValidSortConfig` + `z.enum` contra keys de
    presets fijados en el código del módulo), nada impide que un módulo
    futuro defina `schemas.filter: z.record(z.string(), z.string())` +
    `applyFilter: (qb, filter) => Object.entries(filter).reduce((q, [k, v]) => q.eq(k, v), qb)`
    — tipa perfecto contra `CrudResourceConfig`, pero reabre la inyección de
    nombre de columna vía filtro (ej. `{"filter": {"empresa_propietaria_id":
    "<otro-tenant>"}}`) que el diseño busca evitar. Hoy es disciplina de
    code review, no un invariante forzado por el tipo del sistema o el
    factory. **No se modificó el código en esta ronda** (severidad MEDIA,
    fuera del corte crítico/alto de esta tarea); queda para una revisión
    humana que decida el diseño concreto de una posible mitigación futura
    (ej.: tipar `applyFilter` para que solo pueda recibir un builder
    restringido a los métodos permitidos, o exigir que `schemas.filter` sea
    una allowlist explícita de nombres de campo — no de columnas — resuelta
    por el propio módulo antes de esta capa).

18. **[MEDIA-BAJA — pendiente de revisión humana] La "strictness" de
    `schemas.create`/`schemas.update`/`schemas.filter` es solo documental,
    sin verificación de construcción equivalente a la de `dto`/
    `sortPresets`.** Ubicación: `src/types.ts:117,119,121` (comentarios
    `` /** `.strict()` — responsabilidad del módulo */ ``, sin ningún
    assert real) y `src/crud-resource.ts:292` (`patch = {...input}` se pasa
    completo a `.update()`, confiando en que el schema ya filtró todo). A
    diferencia de `dto` (verificado por `buildSelect` en construcción) y de
    `sortPresets` (verificado por `assertValidSortConfig`), nada en el
    factory comprueba que `schemas.create`/`update`/`filter` sean
    efectivamente `.strict()`/`z.strictObject()`. Si un schema pierde esa
    propiedad (copy-paste de un schema base compartido, o un
    `.passthrough()`/`z.looseObject()` en algún punto de una cadena
    `.extend()`), campos no declarados dejarían de rechazarse y, con
    `.passthrough()`, llegarían intactos hasta `patch`/`insert(input)` —
    mass assignment clásico sin que `crud-kit` lo detecte ni en
    construcción ni en request. **No se modificó el código en esta ronda**
    (severidad MEDIA-BAJA); queda para revisión humana evaluar si conviene
    agregar, en construcción del recurso, un `assertStrictSchema` análogo a
    `assertValidSortConfig` que inspeccione `schema.def.unknownKeys ===
    "strict"` (Zod 4) sobre `schemas.create`/`update`/`filter` y falle rápido
    si no lo es — mismo patrón de "defensa en profundidad, fallar en
    construcción" que ya usa el paquete para `dto` y `sortPresets`.

---

## Estructura

```
packages/crud-kit/
├── package.json
├── tsconfig.json / tsup.config.ts / vitest.config.ts / eslint.config.mjs
├── src/
│   ├── index.ts               # barrel público
│   ├── crud-resource.ts       # el factory
│   ├── types.ts               # CrudResourceConfig, ListInput, SortPreset, CursorPage, OffsetPage, ...
│   ├── pagination/
│   │   ├── cursor.ts          # encode/decode + paginateKeyset (keyset sin .or())
│   │   └── offset.ts          # clamp de page/pageSize + rango
│   └── query/
│       ├── select.ts          # buildSelect(dto) — nunca "*"
│       └── sort.ts            # resolveSortPreset + validación de config
└── tests/
    ├── crud-resource.test.ts
    ├── pagination/{cursor,offset}.test.ts
    ├── query/{select,sort}.test.ts
    └── fixtures/
        ├── fake-security-core.ts  # re-exporta los fakes REALES de security-core/testing
        └── fake-supabase.ts       # query builder in-memory, no pega a una BD real
```
