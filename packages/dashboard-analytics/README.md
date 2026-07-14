# `@modulos/dashboard-analytics`

KPIs **en tiempo real** con **visibilidad de datos según rol**: un vendedor
ve sus propios números, un gerente ve los de su equipo — **mismo
dashboard, distinta data**, según los permisos del subject autenticado.

Tier 3 del monorepo (**Diseño + esqueleto**, ver
`docs/PLAN-MODULOS.md`): la resolución de scope por permiso
(`resolveKpiScope()`), la resolución de períodos (`resolvePeriod()`), el
cálculo de tendencia (`calcKpiComparison()`), el cache en memoria
(`InMemoryKpiCache`), el registry (`KpiRegistry`) y el orquestador
(`computeKpi()`) están **implementados y probados** como lógica pura. Lo
único que este paquete no puede implementar por sí mismo —y no debería— es
el **único punto real de I/O**: la query que trae los números desde
Postgres/Supabase, que la app consumidora inyecta como `KpiDataProvider`.

El **núcleo** (`@modulos/dashboard-analytics`) es agnóstico de Next.js y de
`@supabase/supabase-js`: corre igual en una Server Action, un Route
Handler, un cron o un test, mientras se le inyecte un `KpiDataProvider`. Los
subpaths opcionales **`@modulos/dashboard-analytics/security`** (Server
Action autorizada con `@modulos/security-core`) y
**`@modulos/dashboard-analytics/realtime`** (suscripción a refrescos vía
Supabase Realtime) sí requieren esas dependencias.

---

## Instalación

Dentro de este monorepo (`pnpm` workspaces):

```jsonc
// apps/tu-app/package.json
{
  "dependencies": {
    "@modulos/dashboard-analytics": "workspace:*",
    "zod": "^4.0.0",
    // Solo si vas a usar el subpath /security:
    "@modulos/security-core": "workspace:*",
    // Solo si vas a usar el subpath /realtime:
    "@supabase/supabase-js": "^2.45.0"
  }
}
```

Si el paquete viviera en otro repo:
`"@modulos/dashboard-analytics": "github:tu-org/dashboard-analytics#v0.1.0"`.

`zod` es una **peerDependency requerida** del entry principal
(`request/kpi-request-schema.ts#buildKpiRequestSchema` es parte del núcleo
y no depende de Next.js). `@modulos/security-core` y
`@supabase/supabase-js` son **peerDependencies opcionales de verdad**
(`peerDependenciesMeta.optional: true`) — solo hacen falta si importás
`/security` o `/realtime` respectivamente.

---

## Uso

### 1. Registrar los KPIs al boot de la app

```ts
// src/dashboard/registry.ts
import { KpiRegistry } from "@modulos/dashboard-analytics";
import { sql } from "../db"; // tu propio cliente de Postgres/Supabase

export const kpiRegistry = new KpiRegistry();

kpiRegistry.register({
  id: "ventas.monto_total",
  label: "Monto total de ventas",
  unit: "currency",
  currency: "ARS",
  aggregation: "sum",
  defaultPeriod: "mtd",
  // Nivel de scope -> permiso requerido. Sin entrada = ese nivel no existe
  // para nadie, ni siquiera un super-admin (deny-by-default estructural).
  scopePermissions: {
    own: "kpis.ventas.view.own",
    team: "kpis.ventas.view.team",
    org: "kpis.ventas.view.org",
  },
  // ÚNICO punto de I/O real de todo el paquete — este ejemplo lee de la
  // tabla de rollup sugerida en sql/schema.sql, pero podría ser cualquier
  // fuente (otra tabla, una API externa, un cache propio).
  dataProvider: async ({ scope, period }) => {
    const rows = await sql`
      select coalesce(sum(value), 0) as total
      from dashboard_analytics.kpi_daily_rollup
      where kpi_id = 'ventas.monto_total'
        and subject_id = any(${scope.subjectIds})
        and period_start >= ${period.startIso}::date
        and period_start < ${period.endIso}::date
    `;
    const previousRows = await sql`
      select coalesce(sum(value), 0) as total
      from dashboard_analytics.kpi_daily_rollup
      where kpi_id = 'ventas.monto_total'
        and subject_id = any(${scope.subjectIds})
        and period_start >= ${period.previousStartIso}::date
        and period_start < ${period.previousEndIso}::date
    `;
    return { value: Number(rows[0].total), previousValue: Number(previousRows[0].total) };
  },
});
```

### 2. Calcular un KPI para un subject (código de servidor ya autenticado)

```ts
import "server-only";
import { computeKpi } from "@modulos/dashboard-analytics";
import { kpiRegistry } from "./registry";
import { resolveTeamGroup, resolveOrgGroup } from "./scope-resolvers"; // ver paso 3

const kpiValue = await computeKpi(
  subject, // KpiSubject: { id, permissions, roles } — ya validado por tu capa de auth
  { kpiId: "ventas.monto_total" }, // sin requestedScope: usa el más amplio permitido
  { registry: kpiRegistry, scopeResolverDeps: { resolveTeamGroup, resolveOrgGroup } }
);
// kpiValue: { value, previousValue, deltaAbs, deltaPct, trend, scope, period, stale, ... }
```

Un vendedor sin permiso `"team"` recibe automáticamente `scope: "own"` (solo
sus propios `subjectIds`); un gerente con `"team"` recibe `scope: "team"`
con los `subjectIds` de todo su equipo — **mismo código, distinta data**,
sin ningún `if (rol === "gerente")` en el código de la app.

### 3. Resolver "team"/"org" (típicamente con `@modulos/user-management`)

Este paquete **no conoce jerarquías organizacionales** — los recibe
resueltos:

```ts
// src/dashboard/scope-resolvers.ts
import type { ScopeResolverDeps } from "@modulos/dashboard-analytics";
import { getTeamOfUser, getTeamMemberIds } from "@modulos/user-management"; // o tu propio dominio

export const resolveTeamGroup: ScopeResolverDeps["resolveTeamGroup"] = async (subject) => {
  const team = await getTeamOfUser(subject.id);
  const memberIds = await getTeamMemberIds(team.id);
  return { key: team.id, memberIds };
};
```

### 4. Exponer como Server Action autorizada (opcional)

```ts
// src/dashboard/consultar-kpi.action.ts
"use server";
import { createKpiQueryAction } from "@modulos/dashboard-analytics/security";
import { kpiRegistry } from "./registry";
import { resolveTeamGroup, resolveOrgGroup } from "./scope-resolvers";

export const consultarKpi = createKpiQueryAction({
  action: "dashboard.kpi.query", // debe existir en subject.permissions
  registry: kpiRegistry,
  kpiIds: ["ventas.monto_total", "ventas.cantidad"],
  scopeResolverDeps: { resolveTeamGroup, resolveOrgGroup },
});
```

`consultarKpi` es una Server Action `Result<KpiValue>` normal (el
`Result`/`ErrorCode` REAL de `security-core`): Origin check → `getUser()` →
Zod `.strict()` → `can()` (permiso grueso "puede usar el dashboard") →
`computeKpi()` (scope fino, deny-by-default, ver paso 2) → auditoría
no-bloqueante (solo la FORMA del pedido — KPI, scope, período — nunca el
valor numérico) → `Result<T>`.

### 5. Refrescos en tiempo real (opcional)

```ts
"use client";
import { subscribeToKpiRefresh } from "@modulos/dashboard-analytics/realtime";

const unsubscribe = subscribeToKpiRefresh(supabaseBrowserClient, {
  kpiId: "ventas.monto_total",
  scope: { type: kpiValue.scope.type, key: kpiValue.scope.key },
  onRefresh: () => {
    // volver a llamar a consultarKpi()/computeKpi() — este paquete nunca
    // empuja el valor nuevo por el canal, solo AVISA que cambió.
  },
});
```

Requiere que `sql/schema.sql`/`sql/rls-policies.sql` estén aplicados y que
el job que refresca el rollup inserte en `kpi_refresh_events` — ver
`sql/README.md` y el comentario completo en `src/realtime/subscribe.ts`.

### 6. Tests sin Next.js/Supabase reales

```ts
import { createFakeKpiSubject, createFakeDataProvider, createFakeScopeResolverDeps } from "@modulos/dashboard-analytics/testing";
import { KpiRegistry, computeKpi } from "@modulos/dashboard-analytics";

const registry = new KpiRegistry();
registry.register({
  id: "ventas.monto_total",
  label: "Monto total",
  unit: "count",
  aggregation: "sum",
  defaultPeriod: "mtd",
  scopePermissions: { own: "kpis.ventas.view.own" },
  dataProvider: createFakeDataProvider({ value: 1000, previousValue: 800 }),
});

const value = await computeKpi(
  createFakeKpiSubject({ permissions: ["kpis.ventas.view.own"] }),
  { kpiId: "ventas.monto_total" },
  { registry }
);
```

---

## Integración con `@modulos/security-core`

El núcleo **no importa** `Subject` de `security-core` — define su propia
forma mínima `KpiSubject { id, permissions, roles }`, estructuralmente
compatible (un `Subject` real de `security-core` ya calza sin adaptador).
Esto es lo que permite que `resolveKpiScope()`/`computeKpi()` corran fuera
de un runtime de Next.js/Supabase.

El subpath `/security` sí importa `security-core` y hace tres cosas:

1. Envuelve `computeKpi()` en `authedAction()` (Origin check, `getUser()`,
   `can()` con el permiso GRUESO de la acción, auditoría no-bloqueante).
2. Traduce `DashboardAnalyticsError` (vocabulario propio) al `ErrorCode`
   cerrado de `security-core` vía `toSecurityCoreErrorCode()` — mismo
   patrón que `@modulos/reports-export/security/export-action.ts`.
3. Construye el esquema Zod `.strict()` del pedido con
   `buildKpiRequestSchema()` (whitelist de `kpiId`/scope/preset).

La autorización FINA (qué scope de qué KPI ve este subject) **no** se
modela como una `PolicyFn` de `security-core/authz` — vive enteramente en
`resolveKpiScope()` (ver "Decisiones y supuestos", punto 4, por qué).

Integra también, opcionalmente, con **`@modulos/user-management`**: los
callbacks `ScopeResolverDeps.resolveTeamGroup`/`resolveOrgGroup` son el
punto de costura pensado para respaldarse en las jerarquías de equipos/
organizaciones de ese paquete (`hierarchy/org-tree.ts`,
`membership/membership-service.ts`) sin que `dashboard-analytics` dependa
de él en el `package.json`.

---

## Estructura de datos

No hay tablas propias OBLIGATORIAS (el `dataProvider` puede leer de
cualquier fuente), pero `sql/schema.sql` documenta el patrón recomendado,
fundamentado en la investigación previa (ver más abajo):

```
dashboard_analytics.kpi_daily_rollup     -- 1 fila por (kpi_id, subject_id, día)
  kpi_id, subject_id, team_id, organization_id, period_start, value

dashboard_analytics.kpi_refresh_events   -- notificación liviana para Realtime
  kpi_id, scope_type, scope_key, refreshed_at
```

`kpi_daily_rollup` se puebla con un job programado (pg_cron/Edge Function/
scheduler externo) desde las tablas de negocio reales — fuera del alcance
de este paquete. Un `dataProvider` típico agrega (`sum`) sobre este rollup
filtrando por `subject_id in (scope.subjectIds)` y el rango de
`ResolvedPeriod`. Ver `sql/README.md` para el detalle completo, incluida la
integración opcional con las tablas de `@modulos/user-management` en
`rls-policies.sql`.

---

## Estructura del paquete

```
src/
  types.ts                 KpiSubject, KpiScope, KpiDefinition, KpiValue, ResolvedPeriod, etc.
  errors.ts                 DashboardAnalyticsError (propio, sin depender de security-core)
  registry/                 KpiRegistry — clase instanciable (no singleton), register()/get()/listForSubject()
  scope/                    resolveKpiScope() — deny-by-default, pura salvo callbacks team/org inyectados
  period/                   resolvePeriod() — presets de calendario + ventana "anterior" comparable
  compute/                  calcKpiComparison() (trend) + computeKpi() (orquestador central)
  cache/                    KpiCache (interfaz) + InMemoryKpiCache (única implementación provista)
  request/                  buildKpiRequestSchema() — Zod .strict(), whitelist de kpiId/scope/preset
  security/                 createKpiQueryAction() (subpath opcional, requiere Next + security-core)
  realtime/                 buildKpiRefreshChannelName() + subscribeToKpiRefresh() (subpath opcional, requiere @supabase/supabase-js)
  testing/                  fakes: createFakeKpiSubject, createFakeDataProvider, createFakeScopeResolverDeps
tests/                      vitest — período, scope, comparación, cache, registry, orquestador, schema de request
sql/                        schema.sql + rls-policies.sql de referencia (no ejecutados desde el paquete)
```

---

## Scripts

```bash
pnpm --filter @modulos/dashboard-analytics build       # tsup: ESM + .d.ts
pnpm --filter @modulos/dashboard-analytics test        # vitest run
pnpm --filter @modulos/dashboard-analytics typecheck   # tsc --noEmit
pnpm --filter @modulos/dashboard-analytics lint        # eslint
```

---

## Investigación previa (julio 2026) y decisiones de diseño derivadas

Antes de escribir código se buscaron fuentes de buenas prácticas recientes
para las dos piezas más riesgosas del diseño: cómo servir KPIs "en tiempo
real" desde Postgres sin recalcular agregados pesados en cada request, y
cómo razonar sobre visibilidad de datos por rol sin caer en el error clásico
de RLS + agregados.

1. **Agregación para dashboards: vistas materializadas + refresh
   programado, no recalcular en cada request.** Las fuentes (discusión de
   Supabase sobre materialized views + RLS, guías de arquitectura de
   dashboards sobre Postgres) coinciden en que una vista materializada
   pre-computa agregados costosos una sola vez por refresh en vez de en
   cada lectura — un caso documentado reporta bajar un dashboard de 12s a
   200ms con este patrón. **Decisión**: `sql/schema.sql` sugiere una tabla
   de rollup (`kpi_daily_rollup`, poblada incrementalmente por un job) en
   vez de una vista materializada monolítica recalculada completa en cada
   refresh — mismo principio de fondo (agregar una vez, leer barato
   muchas veces), pero con costo de refresh proporcional a "cuánto cambió"
   en vez de a todo el historial, más apropiado para el objetivo de
   "tiempo real" de este paquete que un `REFRESH MATERIALIZED VIEW`
   completo cada pocos segundos.

2. **RLS no protege agregados por sí sola — hallazgo central para el
   diseño de `resolveKpiScope()`.** Múltiples fuentes (guías de RLS para
   dashboards embebidos, análisis de gobernanza de datos) señalan
   explícitamente: RLS filtra FILAS, pero no impide que alguien con acceso
   a ejecutar su propia consulta agregada (`SELECT COUNT(*)`/`SUM(...)`)
   sobre una tabla sin RLS extraiga información agregada que no debería
   poder ver fila por fila. **Cómo influyó**: es la razón por la que este
   paquete NUNCA deja que el cliente arme su propia query de agregación —
   todo pasa por `KpiDataProvider`, una función de SERVIDOR que ya recibe
   el `scope.subjectIds` cerrado y autorizado; el cliente nunca tiene la
   oportunidad de ejecutar SQL arbitrario contra `kpi_daily_rollup`. RLS en
   `sql/rls-policies.sql` es una SEGUNDA capa de defensa (por si esa tabla
   se expone alguna vez a un rol con acceso SQL directo, ej. una
   herramienta de BI), no la única barrera — ver README §"Decisiones y
   supuestos", punto 4.

3. **Realtime sobre una tabla de eventos liviana, no sobre el agregado
   completo.** No se encontró una fuente única y autorizada que resolviera
   este punto específico para Supabase Realtime + agregados, así que la
   decisión es una extrapolación razonada a partir de cómo funciona
   Postgres Changes (entrega un evento por FILA de la tabla escuchada) +
   el patrón de refresh incremental del punto 1: escuchar directamente
   sobre una vista/tabla de miles de filas agregadas dispararía
   potencialmente miles de eventos por refresh para un solo KPI. Se
   documenta como decisión propia (no una práctica externa citada) en
   `src/realtime/subscribe.ts` y en el punto 6 de "Decisiones y
   supuestos".

Fuentes consultadas (vía búsqueda web, julio 2026): comparativas de
dashboards sobre Supabase/Postgres con foco en materialized views y
Realtime (blog de Tinybird sobre analytics en Supabase, discusión de
GitHub `supabase/discussions#17790` sobre RLS + materialized views);
guías sobre Row-Level Security en PostgreSQL/Supabase y su interacción con
consultas agregadas (Databricks, Tangram Vision, dev.to — "Row-Level
Security for Embedded Dashboards").

---

## Decisiones y supuestos

Cada punto donde el enunciado dejaba una decisión abierta, resuelto con la
opción más segura por defecto y documentado acá:

1. **El núcleo no depende de `@modulos/security-core` ni de
   `@supabase/supabase-js`, ni siquiera vía `import type`.** Mismo criterio
   que `@modulos/reports-export`/`@modulos/notifications` (ver sus propios
   README): `KpiSubject` es una forma mínima propia, estructuralmente
   compatible con `Subject` real. Esto permite testear
   `resolveKpiScope()`/`computeKpi()`/`resolvePeriod()` con Vitest puro, sin
   ningún mock de Next.js/Supabase — ver `tests/`.

2. **Deny-by-default también para `"own"`.** Ver un solo número, "los
   propios", requiere un permiso explícito en `KpiDefinition.scopePermissions.own`
   — nunca se asume gratis por el solo hecho de estar autenticado. Se
   consideró la alternativa "own siempre permitido, sin permiso explícito"
   (menos fricción para el caso común) y se descartó: un proyecto con un
   KPI genuinamente sensible incluso a nivel individual (ej. compensación,
   comisión) necesita poder decir "ni siquiera vos mismo lo ves sin este
   permiso" sin que el paquete tenga una excepción hardcodeada para
   `"own"`.

3. **`KpiRegistry` es una clase instanciable, no un singleton de módulo**
   (a diferencia de `authz/registry.ts` de `security-core`, que sí es un
   Map de módulo). Se decidió así porque un catálogo de KPIs es información
   de NEGOCIO (qué métricas existen, con qué permisos), variable por
   proyecto/línea de negocio/incluso por test, mientras que el registry de
   políticas de `security-core` es infraestructura transversal que
   razonablemente se puebla una sola vez por proceso. Costo aceptado: la
   app consumidora debe pasar explícitamente la instancia de `KpiRegistry`
   a `computeKpi()`/`createKpiQueryAction()` en vez de que quede implícita
   — ver los ejemplos de uso, todos pasan `registry` explícitamente.

4. **La autorización fina de scope vive en `resolveKpiScope()`, no como
   `PolicyFn` de `security-core/authz`.** Se consideró registrar una
   `PolicyFn` por KPI+scope en el registry de `security-core` (ej.
   `"ventas.monto_total.view.team"`) para reusar el motor `can()` existente.
   Se descartó: una `PolicyFn` de `security-core` recibe `(subject, action,
   resource, ctx)` — no tiene forma natural de devolver el `KpiScope`
   RESUELTO (el array de `subjectIds`) como parte de un booleano
   `allowed`. Modelarlo ahí obligaría a un segundo paso separado para
   "ahora resolvé de verdad el scope", duplicando el chequeo de permiso.
   `resolveKpiScope()` hace ambas cosas en un solo paso (autoriza Y
   resuelve) — el costo es que `createKpiQueryAction()` usa un ÚNICO
   `ActionRef` grueso ("puede usar el dashboard") para el `can()` de
   `security-core`, y la autorización realmente fina queda en una segunda
   capa evaluada dentro del `handler`, documentada explícitamente en el
   código (no es un descuido: `authedAction()` en sí no tiene un tercer
   punto de extensión entre `can()` y `handler()` para esto).

5. **Ventana "anterior" para tendencia: misma duración en milisegundos
   inmediatamente antes, no "mismo período del mes/año anterior".** Ver
   razonamiento completo en `src/period/resolve-period.ts`. Evita depender
   de aritmética de calendario (meses de distinta longitud, años
   bisiestos) sin una librería de fechas adicional. Quien necesite
   comparación interanual calendario-exacta debe pedir dos períodos
   `"custom"` explícitos y comparar del lado de la app.

6. **`subscribeToKpiRefresh()` escucha una tabla de eventos liviana
   (`kpi_refresh_events`), nunca el rollup agregado completo.** Ver
   razonamiento en "Investigación previa", punto 3, y el comentario
   completo en `src/realtime/subscribe.ts`.

7. **TTL de cache por defecto: 60 segundos** (`DEFAULT_KPI_TTL_SECONDS`).
   Se buscó balancear "en tiempo real" (un vendedor que recarga ve, como
   máximo, un minuto de anterioridad) contra no pegarle a la fuente de
   datos en cada render de cada widget. Overrideable por KPI vía
   `KpiDefinition.refreshIntervalSeconds` — un KPI genuinamente crítico
   puede bajar su TTL a, ej., 5 segundos; uno de reporte diario puede
   subirlo a una hora.

8. **Fallo del `dataProvider` con cache disponible: "stale-while-revalidate
   degradado", no un error duro.** Si hay una entrada de cache VENCIDA y el
   `dataProvider` falla al refrescar, `computeKpi()` devuelve esa entrada
   vencida con `stale: true` en vez de propagar el error — un número
   desactualizado es preferible a un widget roto para una métrica que por
   definición se refresca sola en el próximo ciclo exitoso. Sin ninguna
   entrada previa (primer request, o cache no configurado), el error SÍ se
   propaga (`PROVIDER_ERROR`) — no hay nada razonable que devolver.

9. **`InMemoryKpiCache` es la única implementación de cache provista, y es
   de un solo proceso.** No comparte estado entre réplicas de un deploy
   horizontal. Documentado como limitación conocida (ver abajo) — la
   interfaz `KpiCache` (2 métodos: `get`/`set`) está pensada para que un
   proyecto en producción con más de una instancia inyecte una
   implementación respaldada por Redis/Upstash sin tocar `computeKpi()`.

10. **Locale/moneda por defecto: `es-AR`/`ARS`/`America/Argentina/Buenos_Aires`.**
    Mismo criterio que `@modulos/reports-export` (ver su README, punto 6):
    el enunciado no fija mercado, se asume el contexto del propio monorepo
    (dominio `v2t.ar`). `timeZone` es overrideable por llamada a
    `resolvePeriod()`/`computeKpi()`; `currency` es obligatorio y explícito
    por KPI cuando `unit === "currency"` (nunca un default silencioso).

11. **`calcKpiComparison()`: `previousValue === 0` y `value !== 0` produce
    `deltaPct: null`, nunca `Infinity`.** Ver razonamiento en
    `src/compute/comparison.ts` — ninguno de `Infinity`/`NaN` serializa
    útilmente ni tiene una representación de UI razonable; `null` es la
    señal explícita de "esta comparación no tiene un porcentaje
    significativo" que la UI debe chequear antes de renderizar un badge.

12. **La autorización grosera de "puede requerir un scope explícito" es
    Zod, la fina es `resolveKpiScope()`.** `buildKpiRequestSchema()` valida
    que `requestedScope` sea uno de los 3 valores resolubles
    (`"own"|"team"|"org"`) — `"custom"` está excluido de la whitelist por
    diseño (nunca es un valor que un CLIENTE deba poder pedir; solo se
    construye del lado del servidor, ya autorizado por la app, para casos
    que no encajan en own/team/org).

---

## Qué falta implementar

- **`KpiDataProvider` real contra Postgres/Supabase** — el único punto de
  I/O de todo el paquete, deliberadamente fuera de su alcance (ver
  "Decisiones y supuestos"). El snippet del paso 1 de "Uso" es el punto de
  partida.
- **`resolveTeamGroup`/`resolveOrgGroup` reales** — típicamente respaldados
  por `@modulos/user-management` (`membership/membership-service.ts`,
  `hierarchy/org-tree.ts` si hay sub-equipos) o el equivalente propio del
  proyecto.
- **`formatKpiValue()`** — este esqueleto expone `KpiValue.unit`/`.currency`
  crudos; formatear a texto de UI (`Intl.NumberFormat` por unit/locale,
  mismo criterio que `formatDisplayValue()` de `@modulos/reports-export`)
  queda pendiente y es deliberadamente sencillo de agregar sin tocar el
  resto del paquete.
- **Wiring de `sql/schema.sql`/`sql/rls-policies.sql`** en el proyecto
  consumidor, incluido el job de refresh del rollup y el `INSERT` en
  `kpi_refresh_events` — ver `sql/README.md`.
- **Verificación de tipos de `src/realtime/subscribe.ts` contra la versión
  real de `@supabase/supabase-js`** que instale el proyecto consumidor: se
  escribió contra la forma pública documentada de `.on("postgres_changes",
  ...)`, pero este monorepo no tiene `node_modules` instalados durante esta
  corrida (`pnpm install` no se ejecutó a propósito) — correr
  `pnpm --filter @modulos/dashboard-analytics typecheck` luego de instalar
  es el primer paso antes de usar este subpath en producción.
- **`allowOverride`/hot-reload de `KpiRegistry` en desarrollo** — funciona
  (`register(def, { allowOverride: true })`), pero no hay todavía un
  helper de conveniencia tipo `registerOrReplace()`.

## Limitaciones conocidas

- **`resolvePeriod()` no hace conversión de zona horaria completa** (ver
  `src/period/resolve-period.ts`) — usa el año/mes/día LOCAL formateado
  con `Intl.DateTimeFormat`, interpretado como medianoche UTC. Suficiente
  para pedir/etiquetar un rango; el `dataProvider` real puede (y en
  proyectos con alta sensibilidad al minuto exacto del corte, debería)
  reinterpretar el rango con `at time zone` en la query SQL real.
- **Sin un `AggregationType` que el paquete efectivamente aplique**: `sum`/
  `avg`/`count`/etc. en `KpiDefinition.aggregation` es hoy solo METADATA
  informativa (para que la UI sepa qué representa el número) — el
  `dataProvider` es quien realmente agrega; este paquete no ejecuta SQL ni
  valida que el resultado devuelto sea consistente con la agregación
  declarada.
- **Sin límite de tasa (rate limiting) sobre `computeKpi()`** — un widget
  mal configurado con polling agresivo y TTL de cache muy bajo podría
  generar carga alta sobre la fuente de datos real; es responsabilidad de
  la app consumidora (ej. el `rateLimiter` opcional de `authedAction()` de
  `security-core` en el subpath `/security`).
