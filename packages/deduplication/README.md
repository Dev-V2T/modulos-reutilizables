# `@modulos/deduplication`

**Estado: diseño + esqueleto (tier 3 del build nocturno).** Este paquete NO
tiene implementación completa: los tipos principales, la SQL de referencia y
el diseño de cada pieza están fijados y documentados, pero la mayoría de las
funciones son stubs con un comentario que describe exactamente el algoritmo
previsto — ver §"Decisiones y supuestos" para qué partes SÍ están
implementadas (las suficientemente chicas/puras/críticas de seguridad como
para resolverlas sin riesgo dentro de un esqueleto) y §"Limitaciones
conocidas" para el resto.

Detección de contactos/clientes duplicados **entre vendedores** (dos
asesores cargaron al mismo cliente por separado) o **entre carteras de
clientes distintas** dentro de un mismo tenant: normalización de campos,
blocking (agrupamiento barato antes de comparar), scoring por similitud de
string, clustering de candidatos en grupos y armado de propuestas de fusión
**siempre revisables por un humano antes de aplicarse**.

Requisito no negociable del diseño (explícito en el enunciado de la tarea):
**nunca cruzar datos entre tenants distintos al comparar.** Este paquete lo
resuelve con tres capas independientes — tipos que exigen `tenantId`
explícito, un guard en runtime (`assertSameTenant()`/`assertAllSameTenant()`)
que es la única pieza de lógica de negocio implementada al 100% en todo el
paquete, y RLS en la base de datos (`sql/rls-policies.sql`) como límite
real — ver decisión 1 más abajo.

---

## Instalación

Dentro de este monorepo (`pnpm` workspaces):

```jsonc
// apps/tu-app/package.json
{
  "dependencies": {
    "@modulos/deduplication": "workspace:*",
    "@modulos/security-core": "workspace:*",
    "zod": "^4.0.0"
  }
}
```

Si el paquete viviera en otro repo: `"@modulos/deduplication":
"github:tu-org/deduplication#v0.1.0"`.

El **núcleo** (`@modulos/deduplication`, entry principal) y **`/visibility`**
son deliberadamente **agnósticos de Next.js** (no importan `next` en ningún
punto del grafo): el scan/scoring de duplicados debe poder correr desde un
worker de cola, un cron externo (Supabase Edge Function + `pg_cron`, Vercel
Cron) o un script batch nocturno, no solo dentro de una Server Action. Solo
**`/security`** requiere `next`/`server-only` (transitivamente, vía
`authedAction()` de `security-core`) — importalo únicamente si vas a exponer
la revisión/fusión de duplicados como Server Actions autorizadas.

---

## Integración con `@modulos/security-core`

Este paquete no reimplementa autenticación, autorización ni auditoría — usa
lo real de `security-core`, mismo patrón que `@modulos/scheduling`:

- **`Subject`** es el tipo de usuario autenticado en toda la capa de
  visibilidad — importado con `import type` desde
  `@modulos/security-core/authz`, costo de runtime cero.
- **`can()`** es la base de `resolveDuplicateScanScope()`
  (`src/visibility/scope.ts`): evalúa permisos como
  `deduplication.contacts.view.own` / `.view.team` / `.view.all`, deny-by-
  default, sin lógica de autorización paralela. Responde directamente al
  caso "entre vendedores": un vendedor con solo `.view.own` nunca ve una
  sugerencia de fusión que involucre contactos de OTRO vendedor, aunque el
  algoritmo de matching sí los haya detectado como candidatos — el filtrado
  de visibilidad es una capa aparte, después del matching, nunca mezclada
  con él.
- **`authedAction()`** es lo que envuelve `createReviewGroupAction()` /
  `createMergeContactsAction()` en `@modulos/deduplication/security`: Origin
  check → `getUser()` → Zod `.strict()` → `can()` → handler → auditoría no
  bloqueante → `Result<T>` de `security-core`. La acción de fusión
  (`createMergeContactsAction()`) además pasa `requireMfa: true` — fusionar
  contactos es destructivo/irreversible sobre datos de clientes reales, así
  que exige el mismo step-up de AAL2 que `security-core` ya expone para
  cualquier acción sensible, en vez de inventar un mecanismo de confirmación
  paralelo.

`security-core` es **agnóstico de negocio y de tenant a propósito** (su
`Subject` no tiene `tenantId` ni `teamId` — ver su `authz/types.ts`). Este
paquete respeta esa frontera en dos frentes distintos:

1. **Equipos** (`TeamResolver`, para `view.team`): costura inyectable propia,
   idéntica en forma a la de `@modulos/scheduling` — este paquete no impone
   un esquema de jerarquía de vendedores/gerentes.
2. **Tenant** (aislamiento duro, no de visibilidad sino de SEGURIDAD): NO se
   resuelve vía `security-core` en absoluto. `security-core` no conoce el
   concepto de tenant, así que este paquete recibe `tenantId` explícito en
   cada función pública del núcleo y lo valida con `assertSameTenant()` —
   ver decisión 1. Es una responsabilidad ortogonal a la de `can()`: `can()`
   contesta "¿este subject puede ver ESTA categoría de datos?"; el guard de
   tenant contesta "¿estos dos datos son siquiera comparables?", una
   pregunta previa que ni siquiera llega a `can()` si falla.

---

## Uso

### 1. Registrar los permisos de visibilidad (Custom Access Token Hook de Supabase)

```
deduplication.contacts.view.all    -> ve sugerencias de todo el tenant
deduplication.contacts.view.team   -> ve las suyas + las de su equipo
deduplication.contacts.view.own    -> ve solo duplicados dentro de su propia cartera
```

### 2. Normalizar contactos antes de compararlos (implementado)

```ts
import { toNormalizedContact } from "@modulos/deduplication";

const normalized = contacts.map(toNormalizedContact);
```

### 3. Particionar por tenant antes de cualquier operación batch (implementado)

```ts
import { partitionByTenant } from "@modulos/deduplication";

// Nunca asumir que "todos los contactos que trajo mi query" son de un solo
// tenant, sobre todo en un job batch que procesa varios tenants por corrida.
const porTenant = partitionByTenant(normalized);
for (const [tenantId, contactosDeEsteTenant] of porTenant) {
  // procesar cada partición por separado — ver decisión 1.
}
```

### 4. Ejecutar el scan de duplicados (implementación pendiente — ver stubs)

```ts
import { findDuplicateCandidates, clusterCandidatesIntoGroups } from "@modulos/deduplication";

const candidates = findDuplicateCandidates(tenantId, contactosDeEsteTenant);
const groups = clusterCandidatesIntoGroups(tenantId, candidates);
// -> persistir en dedup.match_candidates / dedup.duplicate_groups (ver sql/schema.sql)
```

### 5. Resolver qué grupos puede ver el subject actual (implementado)

```ts
import { resolveDuplicateScanScope } from "@modulos/deduplication/visibility";

const { scope, ownerIds } = await resolveDuplicateScanScope(subject, {
  permissionPrefix: "deduplication.contacts",
  teamResolver, // requerido si el subject puede tener scope "team"
});
// scope "own"  -> filtrar grupos cuyos miembros son TODOS ownerUserId = subject.id
// scope "team" -> filtrar grupos cuyos miembros tienen ownerUserId in ownerIds
// scope "all"  -> sin filtro adicional de owner (la RLS igual sigue aplicando)
```

### 6. Exponer revisión y fusión como Server Actions autorizadas

```ts
"use server";
import {
  createReviewGroupAction,
  createMergeContactsAction,
} from "@modulos/deduplication/security";

export const reviewDuplicateGroup = createReviewGroupAction({
  reviewAction: "deduplication.duplicates.review",
  loadGroup: (id) => misDuplicateGroupsStore.findByIdParaTenant(tenantIdActual, id),
  applyDecision: (group, decision) => misDuplicateGroupsStore.updateStatus(group.id, decision),
});

export const mergeContacts = createMergeContactsAction({
  mergeAction: "deduplication.duplicates.merge",
  loadGroup: (id) => misDuplicateGroupsStore.findByIdParaTenant(tenantIdActual, id),
  buildPlan: (group) => planMerge(group, miembrosNormalizadosDelGrupo),
  store: miContactMergeStore, // implementás ContactMergeStore sobre tu tabla real
});
```

---

## Estructura de datos

Ver `sql/schema.sql` (comentado) y `sql/rls-policies.sql`. Resumen:

```
dedup.match_candidates       -- pares candidatos detectados por el scan, con
                               -- score y desglose por campo (JSONB)
  id, tenant_id, contact_a_id, contact_b_id, score, breakdown, computed_at

dedup.duplicate_groups       -- clusters de 2+ contactos potencialmente
                               -- duplicados, con estado de revisión
  id, tenant_id, status, suggested_survivor_contact_id, max_pair_score,
  reviewed_by_user_id, reviewed_at

dedup.duplicate_group_members -- miembros de cada grupo (tenant_id
                                -- denormalizado + trigger de validación,
                                -- ver decisión 1)
  group_id, tenant_id, contact_id

dedup.merge_log               -- log inmutable de fusiones EJECUTADAS
                                -- (auditoría, nunca se actualiza/borra)
  id, tenant_id, group_id, survivor_contact_id, merged_contact_ids[],
  field_resolutions, merged_by_user_id, merged_at
```

Deliberadamente **no hay una tabla `contacts` propia** — ver decisión 2.
`contact_a_id`/`contact_b_id`/`contact_id`/`survivor_contact_id` son `uuid`
sueltos, sin foreign key real hacia la tabla de contactos del proyecto
consumidor (este paquete no conoce su nombre).

---

## Investigación previa (julio 2026) y decisiones derivadas

Antes de fijar el diseño se buscaron fuentes de buenas prácticas recientes:

1. **Blocking + matching de precisión en dos etapas, no comparación
   exhaustiva `O(n²)`** (varias guías 2025/2026 de fuzzy matching/
   deduplicación — Match Data Pro, DataLadder, LatentView Analytics — y el
   paper académico "CBLOCK: An Automatic Blocking Mechanism for Large-Scale
   De-duplication Tasks"). Confirman el patrón adoptado en
   `core/blocking.ts`/`core/matching.ts`: agrupar primero por una key barata
   (blocking) y comparar en detalle solo dentro de cada bucket, en vez de
   evaluar todos los pares. También confirman normalizar ANTES de comparar
   (`core/normalization.ts`) como paso obligatorio, no opcional, para mejorar
   la tasa de match.
2. **Jaro-Winkler para nombres propios, con RapidFuzz/implementaciones en
   C++ como referencia de rendimiento a gran escala** (mismas fuentes de
   fuzzy matching consultadas). Se adoptó Jaro-Winkler para
   `normalizedName`/`normalizedCompany` en `core/similarity.ts` (favorece
   coincidencia de prefijo, apropiado para nombres) — implementado en JS
   puro para este esqueleto, documentando explícitamente en el propio
   archivo que una librería nativa sería la opción de producción a mayor
   escala (ver decisión 6).
3. **RLS como el límite real de aislamiento en sistemas multi-tenant, nunca
   solo el filtro de aplicación** (AWS: "Multi-tenant data isolation with
   PostgreSQL Row Level Security"; DZone: "Multi-Tenant Data Isolation and
   Row Level Security"). Confirman literalmente el enfoque de este paquete:
   *"Una promesa que depende de que cada desarrollador recuerde escribir la
   misma cláusula en cada query no está garantizada, solo es alentada; para
   que el aislamiento sea parte del contrato hay que moverlo a donde no se
   pueda olvidar: al motor de base de datos."* — de ahí que
   `assertSameTenant()` en TypeScript se documente explícitamente como gate
   de aplicación (falla rápido, no es la garantía real) y
   `sql/rls-policies.sql` (`tenant_id = dedup.jwt_tenant_id()` en TODA
   policy) sea el límite verdadero. También confirman **nunca distinguir
   "no encontrado" de "acceso denegado"** en mensajes de error expuestos al
   cliente — de ahí que `TENANT_MISMATCH` se mapee a `FORBIDDEN` (no a un
   código propio) en el borde de `security/authorized-actions.ts`.

Fuentes consultadas (vía búsqueda web, julio 2026): guías 2025/2026 de fuzzy
matching y deduplicación (Match Data Pro, DataLadder, LatentView Analytics,
InterviewQuery), el paper "CBLOCK: An Automatic Blocking Mechanism for
Large-Scale De-duplication Tasks" (arXiv), y guías de aislamiento
multi-tenant con Row Level Security (AWS Database Blog, DZone).

---

## Decisiones y supuestos

Cada punto donde el enunciado dejaba una decisión abierta, resuelto con la
opción más segura por defecto:

1. **Aislamiento de tenant en tres capas independientes, ninguna sustituta
   de la otra.** (a) Tipos: `tenantId` es obligatorio y explícito en
   `Contact`, `NormalizedContact`, `MatchCandidatePair`, `DuplicateGroup` —
   nunca se infiere ni se deja opcional. (b) Runtime: `assertSameTenant()` /
   `assertAllSameTenant()` (`core/tenant-guard.ts`) son la ÚNICA pieza de
   lógica de negocio 100% implementada (no stub) en todo el paquete, y se
   invocan como primera línea de `scoreCandidatePair()`/`planMerge()` aunque
   el resto de esas funciones sea un stub — el requisito de "nunca cruzar
   tenants" no puede quedar pendiente de implementación ni en un esqueleto.
   (c) Base de datos: `sql/rls-policies.sql` filtra TODA policy por
   `tenant_id = dedup.jwt_tenant_id()`, más un trigger en
   `duplicate_group_members` que rechaza un miembro cuyo `tenant_id` no
   coincida con el de su grupo. Mismo principio que ya documentan
   `@modulos/scheduling`/`@modulos/security-core` sobre RLS como límite real
   y la capa de aplicación como gate previo — no una jerarquía nueva, la
   misma aplicada con más capas por ser el requisito de seguridad explícito
   más fuerte de esta tarea.

2. **Sin tabla de contactos propia — este paquete es agnóstico del esquema
   de contactos de la app consumidora.** Se evaluó modelar `Contact` como
   una tabla propia de este paquete (mismo criterio que, por ejemplo,
   `@modulos/scheduling` sí modela `appointments`), pero se descartó: a
   diferencia de un turno o un recordatorio (conceptos que no preexisten en
   casi ningún proyecto), "contactos/clientes" YA es una entidad central de
   cualquier CRM que use este paquete, con su propio esquema, sus propias
   relaciones (pedidos, notas, actividades) y sus propias políticas RLS
   preexistentes. Imponer una tabla paralela obligaría a mantener dos
   fuentes de verdad sincronizadas. Este paquete solo persiste SUS PROPIOS
   resultados de análisis (`dedup.match_candidates`, `dedup.duplicate_groups`)
   referenciando contactos ajenos por `uuid` suelto — mismo patrón que
   `subjectRef` en `@modulos/scheduling` (un id de contacto sin conocer su
   forma).

3. **Nunca comparar un campo crudo contra otro crudo — todo pasa por
   `core/normalization.ts` primero.** `NormalizedContact` es un tipo
   separado de `Contact`, no una versión mutada in-place, para que sea
   imposible pasarle por error datos sin normalizar a
   `scoreCandidatePair()`/`buildBlockingKeys()` (ambos tipan su parámetro
   como `NormalizedContact`, no `Contact`).

4. **Normalización deliberadamente conservadora: sin adivinar país de
   teléfono, sin canonicalizar alias de email por proveedor, sin quitar
   sufijos societarios de razón social.** Cada uno de estos "enriquecimientos"
   podría mejorar el recall en un caso puntual pero también introducir falsos
   positivos/negativos específicos de un dominio que este paquete no conoce
   (ej. asumir que "+" ausente siempre significa el mismo país por defecto).
   Se documenta explícitamente en cada función de `core/normalization.ts`
   como el punto exacto donde un proyecto consumidor debería envolver/
   reemplazar la función si necesita ese comportamiento — nunca se asume
   silenciosamente.

5. **Sin auto-merge por defecto — `MergeStrategy.autoMergeThreshold` es
   `undefined` en `DEFAULT_MERGE_STRATEGY`.** Toda fusión requiere
   confirmación humana (`requiresApproval: true` en todo `MergePlan`
   generado con la estrategia por defecto), sin importar cuán alto sea el
   score del par — incluso una coincidencia exacta de CUIT/RUC. Se descartó
   auto-merge por defecto porque el costo de un falso positivo (fusionar dos
   contactos que en realidad son personas/empresas distintas) es alto y
   potencialmente irreversible sobre datos de clientes reales, mientras que
   el costo de pedir una confirmación de más es bajo. Un proyecto que
   necesite auto-merge para casos extremadamente seguros debe configurarlo
   explícitamente pasando su propio `MergeStrategy`.

6. **Similitud de string en JS puro (Levenshtein + Jaro-Winkler
   implementados a mano), no una librería nativa tipo RapidFuzz.** Ver
   README §"Investigación previa", punto 2: la fuente consultada recomienda
   una librería en C++ para datasets grandes. Se prefirió una implementación
   de referencia en TypeScript puro por dos motivos: (a) es correcta y
   suficientemente rápida para el volumen esperado de una PyME/CRM mediano
   (miles, no millones, de contactos por tenant), y (b) evita una
   dependencia nativa opcional (con binarios prebuildeados por plataforma)
   en un paquete tier 3 de "diseño + esqueleto". Documentado en el propio
   `core/similarity.ts` como el punto de migración si un proyecto necesita
   más volumen.

7. **`Result<T>` propio (`src/result.ts`), no el de `security-core`.**
   Idéntico razonamiento que ya documentan `@modulos/scheduling`
   (decisión 7) y `@modulos/notifications` (decisión 1): importar el
   `Result` real de `security-core` arrastra `next/headers`/
   `next/navigation` a nivel de módulo, rompiendo el objetivo de que el
   núcleo corra también fuera de una app Next.js. Se agrega un código de
   error propio, `TENANT_MISMATCH`, que NO existe en el `ErrorCode` cerrado
   de `security-core` — se mapea a `FORBIDDEN` en el borde de
   `security/authorized-actions.ts` (ver punto siguiente).

8. **`TENANT_MISMATCH` se mapea a `FORBIDDEN` de cara al cliente, nunca se
   expone como código distinto.** Ver README §"Investigación previa", punto
   3: las guías de RLS consultadas son explícitas sobre nunca dejar que un
   mensaje de error distinga "no encontrado" de "acceso denegado" — extiendo
   el mismo principio a "cruce de tenant": un intento (por bug o por
   manipulación deliberada de un `groupId` ajeno) de operar sobre datos de
   otro tenant debe verse, de cara al cliente de la Server Action, idéntico
   a cualquier otro `FORBIDDEN`. El código específico `TENANT_MISMATCH`
   sigue existiendo puertas adentro (`core/tenant-guard.ts`, logs de
   servidor) para diagnóstico, pero nunca cruza al cliente sin traducirse.

9. **Fusión de contactos exige MFA fresco (`requireMfa: true`).**
   `createMergeContactsAction()` en `security/authorized-actions.ts` es la
   única acción de este paquete que pasa `requireMfa: true` a
   `authedAction()` — revisar/descartar un grupo (`createReviewGroupAction()`)
   no lo requiere, porque no escribe sobre los contactos reales todavía.
   Se prefirió reusar el mecanismo de step-up de AAL2 que `security-core` ya
   expone (`isFreshAAL2()`/`AAL2_FRESHNESS_MS`) antes que inventar un
   mecanismo de confirmación paralelo (ej. un modal de "escribí CONFIRMAR").

10. **`TenantId` es un alias de `string`, no un branded type.** Se evaluó
    (mismo dilema que `IsoDateTime` en `@modulos/scheduling`) pero se
    descartó: forzaría a castear en cada borde de I/O (fila de Supabase, JWT
    claim). La garantía real de no-cruce de tenants nunca iba a ser de
    tipos — es `assertSameTenant()` en runtime + RLS en la base, ver
    decisión 1.

11. **`zod` fijado en `^4.0.0`**, igual que el resto de paquetes de este
    workspace — `security-core` ya lo exige como peer y `z.strictObject` es
    API de Zod 4.

12. **Mecanismo de build y layout de subpaths**: `tsup` (esbuild) con cuatro
    entry points (`index`, `visibility/index`, `security/index`,
    `testing/index`), replicando el criterio de partición de
    `@modulos/scheduling`/`@modulos/notifications` (separar por costo de
    dependencias transitivas: solo `security/index` arrastra `next`).

13. **Nota de transparencia sobre `AGENTS.md`** (idéntica a la que ya dejaron
    `@modulos/security-core` y `@modulos/scheduling`): el `AGENTS.md` de este
    repositorio instruye a leer `node_modules/next/dist/docs/` antes de
    escribir código, alegando una versión de Next.js no documentada en el
    entrenamiento del modelo. Se verificó que ni `node_modules/` existe en
    este workspace (no se corrió `pnpm install`, por instrucción explícita)
    ni esa carpeta es una convención real de distribución de Next.js — no
    fue leída ni asumida como fuente. El diseño de este paquete (App Router,
    Server Actions, `authedAction()`, subpaths por costo de dependencias) se
    basó en el código real de `@modulos/security-core` y
    `@modulos/scheduling` ya presentes en este monorepo, y en conocimiento
    verificable sobre Next.js 15/16. Se señala por la misma razón de
    transparencia que las entregas anteriores: no cambia el entregable, pero
    conviene que quede registrado.

---

## Limitaciones conocidas

- **La mayoría de las funciones son stubs, no implementación completa** —
  instrucción explícita de la tarea para este paquete (tier 3, "diseño +
  esqueleto", y explícitamente de menor prioridad esta corrida). Lo que SÍ
  está implementado y testeado: `assertSameTenant()` / `assertAllSameTenant()`
  / `partitionByTenant()` (`core/tenant-guard.ts` — la garantía de seguridad
  central de este paquete), `normalizeName()` / `normalizeEmail()` /
  `normalizePhone()` / `normalizeTaxId()` / `normalizeCompany()` /
  `toNormalizedContact()` (`core/normalization.ts`),
  `levenshteinDistance()` / `levenshteinSimilarity()` / `jaroSimilarity()` /
  `jaroWinklerSimilarity()` (`core/similarity.ts`), y
  `resolveDuplicateScanScope()` (`visibility/scope.ts`). Quedan como stub
  (con el algoritmo documentado en comentario, y el guard de tenant SÍ
  ejecutándose donde aplica): `buildBlockingKeys()` / `groupByBlockingKey()`
  (`core/blocking.ts`), `scoreCandidatePair()` / `findDuplicateCandidates()` /
  `clusterCandidatesIntoGroups()` (`core/matching.ts`), y `planMerge()` /
  `executeMerge()` (`core/merge.ts`) — y por lo tanto las Server Actions de
  `security/authorized-actions.ts` que dependen de ellas.
- **No se corrió `pnpm install`, `pnpm build` ni `pnpm test`** (instrucción
  explícita de la tarea). Los tests existentes (`tests/core/`,
  `tests/visibility/`) están escritos para pasar una vez instaladas las
  dependencias del monorepo, pero no hay una corrida real que lo confirme.
  `tests/visibility/scope.test.ts` además requiere `@modulos/security-core`
  resoluble vía workspace (mismo caveat que documentan los tests de
  `@modulos/scheduling`).
- **`ContactMergeStore`/el store de `duplicate_groups` son interfaces, no
  implementaciones Supabase.** Este paquete no incluye ningún adapter
  Supabase de referencia — es tier 3, sin ese nivel de profundidad previsto
  (mismo límite que documenta `@modulos/scheduling` sobre
  `AppointmentStore`/`ReminderStore`).
- **Sin deduplicación fuzzy de direcciones postales.** El diseño cubre
  nombre, email, teléfono, identificador fiscal y empresa; una dirección
  postal necesitaría su propia normalización (geocoding/parsing de
  direcciones), fuera del alcance de este esqueleto.
- **Sin soporte de idiomas con escritura no latina** (ej. transliteración
  para comparar nombres en cirílico/CJK contra su romanización). La
  normalización de nombres (`normalizeName()`) asume texto en alfabeto
  latino con diacríticos (español, portugués, etc.).
- **`RLS de ejemplo (`sql/rls-policies.sql`) asume claims JWT específicos**
  (`tenant_id`, `permissions`) que el proyecto consumidor debe poblar vía su
  propio Custom Access Token Hook — no es una policy genérica que funcione
  sin adaptación, y el claim `tenant_id` en particular es una convención de
  ESTE paquete (no de `security-core`, que es agnóstico de tenant) —
  cualquier proyecto que ya tenga su propio claim de tenant con otro nombre
  debe ajustar `dedup.jwt_tenant_id()`.

---

## Estructura

```
packages/deduplication/
├── package.json
├── tsconfig.json / tsup.config.ts / vitest.config.ts / eslint.config.mjs
├── src/
│   ├── index.ts                  # barrel núcleo (Next-agnóstico)
│   ├── types.ts                  # Contact, NormalizedContact, MatchCandidatePair,
│   │                              # DuplicateGroup, MergePlan, etc.
│   ├── result.ts                 # Result<T>/ok/err propios (ver decisión 7)
│   ├── core/
│   │   ├── tenant-guard.ts        # assertSameTenant/assertAllSameTenant/partitionByTenant — IMPLEMENTADO
│   │   ├── normalization.ts       # normalizeName/Email/Phone/TaxId/Company — IMPLEMENTADO
│   │   ├── similarity.ts          # Levenshtein + Jaro-Winkler — IMPLEMENTADO
│   │   ├── blocking.ts            # buildBlockingKeys/groupByBlockingKey — STUB
│   │   ├── matching.ts            # scoreCandidatePair/findDuplicateCandidates/clusterCandidatesIntoGroups — STUB (guard de tenant real)
│   │   └── merge.ts               # ContactMergeStore + planMerge/executeMerge — STUB (guard de tenant real)
│   ├── visibility/
│   │   ├── types.ts                # TeamResolver, DuplicateScopeResult
│   │   └── scope.ts                # resolveDuplicateScanScope() — IMPLEMENTADO
│   ├── security/
│   │   ├── index.ts                # subpath @modulos/deduplication/security
│   │   └── authorized-actions.ts   # createReviewGroupAction/createMergeContactsAction — STUB
│   └── testing/
│       └── fakes.ts                # createFakeTeamResolver, createInMemoryContactMergeStore, buildTestContact
├── sql/
│   ├── README.md
│   ├── schema.sql                  # match_candidates + duplicate_groups + duplicate_group_members + merge_log
│   └── rls-policies.sql            # RLS por tenant + por rol/equipo (own/team/all)
└── tests/
    ├── core/tenant-guard.test.ts
    ├── core/normalization.test.ts
    ├── core/similarity.test.ts
    └── visibility/scope.test.ts
```
