# `@modulos/feature-flags`

**Estado: diseño + esqueleto (tier 3 del build nocturno, ver
`docs/PLAN-MODULOS.md`).** Este paquete NO tiene implementación completa: los
tipos principales, el esquema SQL de referencia y el diseño de cada pieza
están fijados y documentados, pero las funciones que requieren I/O real son
stubs con un comentario que describe exactamente el algoritmo previsto — ver
§"Decisiones y supuestos" para qué partes SÍ están implementadas (las
suficientemente chicas/puras como para resolverlas sin riesgo dentro de un
esqueleto) y §"Limitaciones conocidas" para el resto.

Activación/desactivación de funcionalidades **por cliente (tenant)**, sin
necesidad de redeploy: una **definición global** por flag (con su propio
kill switch general) y, opcionalmente, un **override por tenant** (con su
propio kill switch acotado a ese cliente). **Mutar un flag es un permiso de
alto privilegio**: un flag mal puesto puede exponer datos sensibles (ej.
prender por error una vista de reportes financieros para el tenant
equivocado), así que toda escritura pasa por `authedAction()` de
`@modulos/security-core` con **MFA fresco exigido por defecto**.

Construido **sobre** `@modulos/security-core`, nunca al lado ni en reemplazo
suyo: autorización (`can()`) y auditoría de cada mutación pasan 100% por
`security-core`. Este paquete no reimplementa autenticación, autorización ni
un sistema de roles propio — su único aporte es el modelo de datos y la
lógica de resolución de un flag.

---

## Instalación

Dentro de este monorepo (`pnpm` workspaces):

```jsonc
// apps/tu-app/package.json
{
  "dependencies": {
    "@modulos/feature-flags": "workspace:*",
    "@modulos/security-core": "workspace:*",
    "next": "^15.2.3",
    "zod": "^4.0.0"
  }
}
```

Si el paquete viviera en otro repo: `"@modulos/feature-flags":
"github:tu-org/feature-flags#v0.1.0"`.

### Los tres entry points del paquete

| Import | Contenido | ¿Requiere Next? |
|---|---|---|
| `@modulos/feature-flags` | Tipos, `resolveFlagValue()`/`resolveMissingFlag()` (evaluador puro), `createInMemoryFlagCache()`, `FlagStore`/`FeatureFlagService` (contratos + stub) | No |
| `@modulos/feature-flags/security` | `createSetFlagOverrideAction()` / `createSetGlobalKillSwitchAction()` — integración con `authedAction()` de `security-core` para mutaciones vía Server Actions | Sí (transitivamente, vía `security-core`) |
| `@modulos/feature-flags/testing` | `createInMemoryFlagStore()` — fake de `FlagStore` para tests | No |

El **núcleo** (`@modulos/feature-flags`) es deliberadamente agnóstico de
Next.js: la evaluación de un flag corre igual dentro de una Server Action,
una Route Handler, un worker de cola, un cron externo o un script. Solo el
subpath `/security` requiere Next — importalo únicamente si vas a exponer
mutaciones de flags como Server Actions autorizadas (el caso normal en una
app consumidora real).

---

## Integración con `@modulos/security-core`

Este paquete no reimplementa auth, autorización ni auditoría — usa lo real
de `security-core`:

- **`Subject`** es el usuario autenticado en toda mutación; su `id` queda
  como `updatedBy` en cada `FlagDefinition`/`FlagOverride` escrita.
- **`can()`** decide si el subject puede ejecutar el `ActionRef` de la
  mutación — deny-by-default, sin lógica de autorización paralela. Este
  paquete no trae su propio concepto de "quién puede togglear flags": eso
  vive 100% en las policies de `security-core` que el proyecto consumidor
  registre para los dos `ActionRef` que este paquete usa (ver "Uso" abajo).
- **`authedAction()`** es lo que envuelve `createSetFlagOverrideAction()` y
  `createSetGlobalKillSwitchAction()` en `@modulos/feature-flags/security`:
  Origin check → `getUser()` → Zod `.strictObject()` → `can()` → **MFA
  fresco (`requireMfa: true` por defecto)** → handler → auditoría no
  bloqueante → `Result<T>` de `security-core`.
- La **lectura/evaluación** de un flag (`FeatureFlagService.evaluate()`) NO
  pasa por `authedAction()` ni por `can()` — ver "Decisiones y supuestos" §9
  y §10 sobre qué SÍ debe garantizar el código consumidor en ese camino.

`security-core` es agnóstico de negocio a propósito (no conoce qué es un
"tenant"). Este paquete respeta esa frontera: `TenantId` es un `string`
opaco resuelto por el proyecto consumidor, nunca algo que se le pida a
`security-core`.

---

## Estructura de datos

Dos entidades centrales (ver `src/types.ts` y `sql/schema.sql`):

```
FlagDefinition (1 fila por flag)          FlagOverride (0..N filas por flag, 1 por tenant)
├── key: string (PK)                      ├── flagKey: string (FK -> FlagDefinition.key)
├── kind: release|ops|permission|         ├── tenantId: string
│         experiment                      ├── value: FlagValue
├── description: string                   ├── enabled: boolean  <- kill switch DE ESE TENANT
├── defaultValue: FlagValue                ├── reason: string (mín. 10 chars, obligatorio)
├── enabled: boolean  <- kill switch       ├── createdAt / updatedAt
│         GLOBAL                          └── updatedBy: string (Subject.id)
├── createdAt / updatedAt
└── updatedBy: string | null
```

`FlagValue = boolean | string | number | Record<string, unknown>` — unión
cerrada, no un genérico `<T>` sin restricción (ver "Decisiones y supuestos"
§11).

La resolución de qué valor "gana" para un `(flagKey, tenantId)` dado es
`resolveFlagValue()` en `src/evaluator.ts` — pura, sin I/O, con esta
precedencia (de mayor a menor):

1. `FlagDefinition.enabled === false` → kill switch **global** → siempre
   `defaultValue`, sin importar el override.
2. `FlagOverride` existe y `enabled === false` → kill switch **de ese
   tenant** → `defaultValue`.
3. `FlagOverride` existe y `enabled === true` → `FlagOverride.value`.
4. Sin override → `defaultValue`.

---

## Uso

### 1. Registrar los dos `ActionRef` de mutación (`policies.ts` del módulo consumidor)

```ts
// src/modules/feature-flags/policies.ts
import { registerPolicy } from "@modulos/security-core";

// RBAC puro: alcanza con que el subject tenga el permiso en
// subject.permissions (poblado por el Custom Access Token Hook de
// Supabase) — no hace falta una PolicyFn si no hay una regla ABAC/ReBAC
// adicional. Se muestra acá solo como referencia de qué ActionRef existen.
// "feature_flags.overrides.manage" -> togglear el override de UN tenant.
// "feature_flags.global.manage"    -> togglear el kill switch GLOBAL
//                                      (privilegio estrictamente mayor).
```

### 2. Implementar `FlagStore` sobre tu propio esquema Supabase (`store.ts`)

```ts
// src/modules/feature-flags/store.ts
import "server-only";
import type { FlagStore } from "@modulos/feature-flags";
import { createSupabaseServerClient } from "@modulos/security-core/auth";

export function createSupabaseFlagStore(): FlagStore {
  // Implementación real pendiente — ver sql/schema.sql para las columnas
  // exactas y el contrato de cada método en src/service.ts (FlagStore).
  throw new Error("createSupabaseFlagStore() no implementado");
}
```

### 3. Exponer las Server Actions de mutación (`actions.ts`)

```ts
// src/modules/feature-flags/actions.ts
"use server";
import "server-only";
import {
  createSetFlagOverrideAction,
  createSetGlobalKillSwitchAction,
} from "@modulos/feature-flags/security";
import { createInMemoryFlagCache } from "@modulos/feature-flags"; // o el cache compartido real de tu app
import { createSupabaseFlagStore } from "./store";

const store = createSupabaseFlagStore();
const cache = createInMemoryFlagCache();

export const setFlagOverride = createSetFlagOverrideAction({
  action: "feature_flags.overrides.manage",
  store,
  cache,
  // requireMfa: true es el default — no hace falta pasarlo.
});

export const setGlobalKillSwitch = createSetGlobalKillSwitchAction({
  action: "feature_flags.global.manage",
  store,
  cache,
});
```

### 4. Leer flags en un Server Component — solo las keys que hacen falta

```ts
// Server Component
import { createFeatureFlagService } from "@modulos/feature-flags";
import { createSupabaseFlagStore } from "@/modules/feature-flags/store";

const service = createFeatureFlagService({ store: createSupabaseFlagStore() });

const flags = await service.evaluateMany(
  ["beta.dashboard_v2", "ops.exportar_pdf_kill_switch"],
  { tenantId: currentTenantId, fallback: false } // tenantId resuelto server-side, ver §10
);

// Pasar SOLO los valores booleanos resultantes al Client Component, nunca
// el objeto `flags` completo ni el inventario de keys existentes.
```

### 5. Testing con el fake incluido

```ts
import { createInMemoryFlagStore } from "@modulos/feature-flags/testing";

const store = createInMemoryFlagStore({
  definitions: [
    {
      key: "beta.dashboard_v2",
      kind: "release",
      description: "Dashboard v2 en beta",
      defaultValue: false,
      enabled: true,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      updatedBy: null,
    },
  ],
});
```

---

## Investigación previa (2025-2026)

Antes de escribir el diseño se revisaron fuentes de buenas prácticas
actuales sobre feature flags multi-tenant, para contrastar contra las
decisiones tomadas:

- Guías 2025/2026 sobre feature flags en SaaS (LaunchDarkly, "Feature Flags
  101"; Octopus Deploy, "The 12 Commandments Of Feature Flags In 2025";
  designrevision.com, "SaaS Feature Flags: Implementation Guide (2026)" y
  "Feature Flags: 12 Best Practices") coinciden en distinguir **cuatro
  tipos** de flag (release, experiment, ops/kill-switch, permission), y en
  que los **kill switches** son el tipo más crítico: deben evaluar
  rápido, **defaultear a un estado seguro**, y ser accesibles sin pasar por
  un despliegue de código. Se adoptó la taxonomía (`FlagKind`) y el
  concepto de kill switch (a nivel global Y a nivel de tenant) directamente
  de estas fuentes.
- La especificación de [OpenFeature](https://openfeature.dev/specification/)
  (sección "Evaluation Context") define un `targetingKey` que identifica de
  forma unívoca al sujeto de una evaluación, más atributos custom para
  segmentación. Se adoptó la forma (`FlagEvaluationContext.targetingKey`)
  como convención reconocible, pero **no se adoptó la especificación
  completa** (proveedores, hooks, resolución jerárquica de contexto
  API→transaction→client→invocation) — ver más abajo por qué.

**Dónde se siguió un enfoque distinto al hallado, y por qué:**

- Se consideró implementar el paquete como un *provider* de OpenFeature
  (adoptar su SDK/interfaz completa) en vez de un contrato propio más chico.
  Se descartó para un esqueleto tier 3: OpenFeature está diseñado para
  soportar targeting por atributos arbitrarios de usuario individual y
  fractional rollout (% de usuarios), que es más superficie de la que este
  paquete necesita (evaluación por **tenant**, no por usuario — ver
  decisión de alcance §1 abajo). Adoptarlo habría significado además una
  dependencia externa nueva para un beneficio que el caso de uso no pide
  todavía. Se tomó prestada la idea de `targetingKey` (nombre reconocible
  para quien conozca OpenFeature) sin el resto del aparato.
- La recomendación de que un kill switch "debe evaluar instantáneo, sin
  llamadas remotas" se adoptó como el motivo central de tener una cache en
  memoria con TTL corto (`createInMemoryFlagCache()`, implementada de
  verdad en este esqueleto), pero **no** se adoptó literalmente "cero
  llamadas remotas": en un despliegue serverless multi-instancia (Vercel),
  la única fuente de verdad consistente entre instancias sigue siendo la
  base de datos — ver "Decisiones y supuestos" §8 para el razonamiento
  completo de por qué esto es una limitación real, documentada, y no un
  descuido.

---

## Decisiones y supuestos

Esta sección documenta cada punto donde una decisión quedaba abierta,
tomando siempre la opción más segura por defecto.

1. **La evaluación es siempre por TENANT (cliente), nunca por usuario
   individual.** `FlagEvaluationContext.targetingKey` es siempre
   `tenantId`. Se consideró soportar overrides por usuario además de por
   tenant (más cerca de un feature-flag SaaS genérico tipo LaunchDarkly),
   pero se descartó para este esqueleto: el pedido explícito es "por
   cliente", y agregar un segundo nivel de precedencia (usuario > tenant >
   global) multiplica la superficie de la matriz de resolución sin que
   haya un caso de uso concreto pedido todavía. Si en el futuro hace falta,
   se agrega como un tercer nivel de precedencia ENCIMA del actual (más
   específico que tenant), nunca reemplazándolo.

2. **El kill switch GLOBAL siempre gana sobre cualquier override de
   tenant, incluso uno que diga `enabled: true`.** Es la regla de mayor
   peso de `resolveFlagValue()` y está cubierta por test
   (`tests/evaluator.test.ts`). Alternativa considerada: que un override de
   tenant explícito pudiera "revivir" un flag apagado globalmente (útil,
   por ejemplo, si un cliente pagó por acceso anticipado a algo que está
   globalmente en kill-switch por un incidente). Se descartó: un kill
   switch global existe específicamente para incidentes donde se necesita
   apagar TODO sin excepciones ni tener que auditar cada override de tenant
   uno por uno — permitir una excepción ahí reintroduce exactamente el
   riesgo que el kill switch global existe para eliminar.

3. **Las Server Actions de mutación (`security/actions.ts`) exigen MFA
   fresco por defecto (`requireMfa: true`), overrideable explícitamente por
   el consumidor.** Es la traducción directa del requisito del pedido
   ("permiso de alto privilegio, ya que un flag mal puesto puede exponer
   datos sensibles") al mecanismo real que ya provee `security-core`
   (`isFreshAAL2`/`AAL2_FRESHNESS_MS`, ver su `auth/session.ts`). Se decidió
   que el default sea `true` — degradar la exigencia de MFA debe ser una
   decisión explícita y documentada de un proyecto consumidor puntual, no
   el comportamiento implícito de este paquete.

4. **Hay DOS `ActionRef` distintos para mutar flags, no uno solo:**
   `SetFlagOverrideActionConfig.action` (override de UN tenant) y
   `SetGlobalKillSwitchActionConfig.action` (kill switch GLOBAL, todos los
   tenants). Un admin de cuenta/CS de un cliente puntual puede
   razonablemente tener el primero sin el segundo; un ingeniero on-call
   respondiendo a un incidente necesita el segundo. Combinarlos en un único
   permiso obligaría a elegir entre sobre-otorgar (el admin de cuenta puede
   apagar la feature para TODOS) o sub-otorgar (nadie puede actuar rápido
   en un incidente sin el permiso más amplio).

5. **`reason` es obligatorio (mínimo 10 caracteres) en TODA escritura** —
   tanto override de tenant como kill switch global — validado por Zod en
   `security/actions.ts` antes de llegar a `can()`. `security-core` ya
   audita CADA mutación exitosa vía su `AuditSink` no bloqueante (quién,
   cuándo, qué acción), pero eso no incluye por qué se hizo el cambio de
   negocio; `reason` completa esa auditabilidad directamente en la fila
   misma, consultable sin tener que cruzar contra la tabla de auditoría de
   `security-core`.

6. **La metadata de auditoría de `security-core` (`auditMetadata`) NUNCA
   incluye `value` crudo — solo `flagKey`, `tenantId`, `enabled`,
   `reason`.** Se consideró auditar el valor completo (útil para reconstruir
   "qué decía el flag antes/después" desde el log de auditoría). Se
   descartó: `FlagValue` admite `Record<string, unknown>`, que en un caso
   de uso real podría terminar cargando datos de configuración sensibles
   (ej. un límite de crédito, una URL interna) — auditar eso duplicaría ese
   dato sensible en un segundo sistema (el de auditoría de `security-core`)
   sin necesidad. Si un proyecto consumidor necesita el historial completo
   de valores, la forma segura es que su propio `FlagStore` lo versione en
   una tabla propia (con las mismas políticas de acceso que
   `feature_flag_overrides`), no que viaje por la auditoría genérica.

7. **Un flag sin `FlagDefinition` (typo, borrado, todavía no seedeado)
   NUNCA lanza.** `resolveMissingFlag()` devuelve el `fallback` que el
   CALLER debe proveer explícitamente (`EvaluateOptions.fallback` es
   obligatorio, sin default implícito). Se descartó cualquier default
   implícito global (ej. `false` siempre, o `true` siempre): asumir un
   valor para un flag que ni siquiera existe en la base es exactamente el
   tipo de comportamiento silencioso que puede exponer una feature no
   pensada para estar activa. Forzar al caller a poner `fallback`
   explícito en cada llamada hace que esa pregunta ("¿y si esto no está
   configurado?") sea imposible de ignorar en el código consumidor.

8. **La cache (`createInMemoryFlagCache()`) es de un único proceso, con TTL
   corto (30s por defecto) — NO una garantía de propagación instantánea
   multi-instancia.** `invalidate()`/`invalidateAll()` (llamados desde
   `security/actions.ts` tras cada mutación) solo limpian la cache de LA
   INSTANCIA de proceso donde corrió esa Server Action; en un despliegue
   serverless (Vercel: múltiples instancias/regiones, sin memoria
   compartida), otras instancias siguen sirviendo el valor cacheado hasta
   que vence su propio TTL. El mecanismo REAL de propagación acotada es el
   TTL corto, no `invalidate()` (que es un best-effort, "más rápido en el
   caso feliz de una sola instancia o de desarrollo local"). Se documenta
   explícitamente para que ningún consumidor asuma "toggleo el flag y se
   propaga instantáneo a todo el fleet" — con un kill switch de verdad
   crítico, el proyecto consumidor debe decidir si 30s de posible demora es
   aceptable o si necesita bajar el TTL / invertir en un mecanismo de
   invalidación distribuida (ej. Supabase Realtime broadcast, Redis pub/sub)
   — deliberadamente fuera de alcance de este esqueleto (ver "Limitaciones
   conocidas").

9. **La evaluación de un flag (`FeatureFlagService.evaluate()`) NO pasa por
   `can()` de `security-core`.** Leer si un flag está prendido no es, en sí
   mismo, una acción que necesite un permiso de negocio — es más parecido a
   leer config. Se consideró gatear también la lectura, se descartó:
   forzaría a cada Server Component que solo quiere decidir "¿muestro este
   botón?" a tener un `ActionRef` de lectura registrado, sin beneficio de
   seguridad real (el dato expuesto es "esta feature está prendida/apagada
   para tu tenant", no el contenido de la feature en sí). Lo que SÍ es
   estrictamente gateado por `can()` + MFA es la ESCRITURA (ver §3).

10. **El `tenantId` usado para evaluar SIEMPRE debe resolverse del lado
    servidor a partir de la sesión/contexto autenticado — nunca aceptar un
    `tenantId` arbitrario provisto por el cliente, ni siquiera para
    lectura.** Este paquete no impone de dónde sale `tenantId` (no conoce
    el modelo de tenants del proyecto consumidor, igual que
    `security-core` no conoce `teamId`), pero este es, con diferencia, el
    error más peligroso que un consumidor podría cometer: si un endpoint de
    lectura confía en un `tenantId` que viene del body/query de la request
    en vez de derivarlo del `Subject` autenticado, cualquier usuario
    autenticado podría enumerar/leer el estado de flags de OTRO cliente —
    exactamente la clase de fuga de datos sensibles que motiva que la
    ESCRITURA sea de alto privilegio en primer lugar. Se documenta acá con
    el máximo énfasis posible porque el tipo de este paquete no puede
    forzarlo estructuralmente.

11. **`FlagValue` es una unión cerrada (`boolean | string | number |
    Record<string, unknown>`), no un genérico `<T>` sin restricción.**
    Permite que la validación Zod de `security/actions.ts`
    (`z.union([...])`) sea exhaustiva y rechace en el borde cualquier
    forma no serializable (funciones, clases, `Date`, `Map`/`Set`) antes de
    que llegue a persistirse como JSON.

12. **`upsertOverride()`/`setDefinitionEnabled()` reciben `updatedBy`
    explícito (el `subject.id` de quien mutó), nunca lo infieren
    internamente.** Mismo criterio que el resto del ecosistema
    (`security-core`, `scheduling`): un `FlagStore` nunca debe asumir que
    hay una sesión/cookie ambient disponible — lo recibe como parámetro
    explícito de quien ya lo resolvió (la Server Action, que lo tiene desde
    `authedAction()`).

13. **`zod` se fija en `^4.0.0`**, igual que el resto del workspace —
    misma instancia vía `workspace:*`/`peerDependency`, para que los
    genéricos de Zod tipen correctamente contra la misma versión que usa
    `security-core`.

14. **No se corrieron los tests en este entorno.** La tarea indicó
    explícitamente no correr `npm install`; por lo tanto
    `pnpm --filter @modulos/feature-flags test` no se ejecutó acá. Los dos
    archivos de test incluidos (`tests/evaluator.test.ts`,
    `tests/cache.test.ts`) cubren únicamente las dos piezas que SÍ tienen
    implementación real (`resolveFlagValue()`/`resolveMissingFlag()` en
    `evaluator.ts`, `createInMemoryFlagCache()` en `cache.ts`) — no
    reemplazan una corrida real de `vitest` ni de `tsc --noEmit` dentro del
    monorepo instalado.

---

## Limitaciones conocidas

- **`FeatureFlagService` y `FlagStore` (Supabase) son stubs.** Solo el
  contrato y el algoritmo previsto están fijados (ver comentarios en
  `src/service.ts`); no hay una implementación real contra Supabase
  incluida en este paquete — cada proyecto consumidor debe escribir su
  propio `FlagStore` (ver "Uso" §2).
- **Sin segmentación fina ni % de rollout.** `FlagEvaluationContext.attributes`
  existe en el tipo como reserva para el futuro, pero `resolveFlagValue()`
  no lo usa — la única dimensión de segmentación hoy es `tenantId`.
- **Sin invalidación de cache distribuida.** `invalidate()`/
  `invalidateAll()` solo afectan la instancia de proceso local (ver
  "Decisiones y supuestos" §8); no hay integración con Supabase Realtime,
  Redis pub/sub, ni ningún otro mecanismo cross-instancia incluido.
- **Sin versionado/historial de valores.** Un `upsertOverride()` reemplaza
  el override anterior por completo; no queda un historial navegable de
  valores pasados dentro de este paquete (más allá del `AuditSink` genérico
  de `security-core`, que registra la mutación pero no un diff de valores).
- **Sin UI de administración.** El paquete expone tipos + Server Actions;
  la pantalla desde la que un admin togglea flags es responsabilidad 100%
  del proyecto consumidor.
- **No se ejecutaron los tests en este entorno** (ver "Decisiones y
  supuestos" §14); quedan escritos y listos para correr una vez que el
  monorepo esté instalado.
- **Sin auditoría de seguridad adversarial dedicada** (a diferencia de
  `security-core`/`crud-kit`, que sí pasaron por esa ronda según
  `docs/PLAN-MODULOS.md`): este paquete es tier 3 ("Diseño + esqueleto"),
  el nivel de profundidad más bajo de la corrida nocturna. Tratalo como un
  diseño razonado y un armazón de tipos correcto que todavía no reemplaza
  una revisión de seguridad humana ni una implementación completa antes de
  usarse contra un cliente real.

---

## Estructura

```
packages/feature-flags/
├── package.json
├── tsconfig.json / tsup.config.ts / vitest.config.ts / eslint.config.mjs
├── sql/
│   ├── README.md
│   ├── schema.sql          # feature_flag_definitions, feature_flag_overrides
│   └── rls-policies.sql    # lectura abierta, escritura cerrada (deny-by-default)
├── src/
│   ├── index.ts             # barrel raíz: tipos + evaluador + cache + service (agnóstico de Next)
│   ├── types.ts             # FlagDefinition, FlagOverride, FlagEvaluationContext, ...
│   ├── result.ts            # Result<T> propio del paquete (no el de security-core)
│   ├── evaluator.ts         # resolveFlagValue()/resolveMissingFlag() — REAL, puro
│   ├── cache.ts             # FlagCache + createInMemoryFlagCache() — REAL, TTL en memoria
│   ├── service.ts           # FlagStore (puerto) + FeatureFlagService — STUB
│   ├── security/
│   │   ├── index.ts
│   │   └── actions.ts       # createSetFlagOverrideAction()/createSetGlobalKillSwitchAction(),
│   │                        # sobre authedAction() de security-core (requireMfa: true por defecto)
│   └── testing/
│       ├── index.ts
│       └── fakes.ts         # createInMemoryFlagStore() — fake de FlagStore para tests
└── tests/
    ├── evaluator.test.ts
    └── cache.test.ts
```
