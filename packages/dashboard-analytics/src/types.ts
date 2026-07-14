/**
 * Contrato público de `@modulos/dashboard-analytics`.
 *
 * Decisión estructural (ver README §"Decisiones y supuestos", punto 1): el
 * núcleo NO importa `Subject` de `@modulos/security-core` — define su propia
 * forma mínima (`KpiSubject`) estructuralmente compatible. Esto es lo que
 * permite que `resolveKpiScope()`/`computeKpi()` corran en un worker, un
 * cron o un test sin ningún runtime de Next.js/Supabase de por medio. El
 * subpath `@modulos/dashboard-analytics/security` es el único punto que
 * conoce el `Subject` real y lo pasa tal cual (ya es compatible por forma).
 */
export interface KpiSubject {
  id: string;
  /** Claims planos, mismo vocabulario que `Subject.permissions` de
   * security-core (ej. "kpis.ventas.view.team"). */
  permissions: readonly string[];
  roles: readonly string[];
}

/** Unidad de presentación de un KPI. Determina el formato de
 * `formatKpiValue()` (no incluido en el núcleo de este esqueleto — ver
 * README, "Qué falta implementar") y el `numFmt` sugerido para exportar. */
export type KpiUnit = "count" | "currency" | "percent" | "duration_ms" | "ratio";

export type AggregationType = "sum" | "avg" | "count" | "count_distinct" | "min" | "max";

export type TrendDirection = "up" | "down" | "flat";

/**
 * Nivel de visibilidad de un KPI. Deliberadamente cerrado a 4 valores (no
 * `string & {}` como `OrgRole` en `@modulos/user-management`): a diferencia
 * de un rol de negocio (que varía por proyecto), el CONCEPTO de "mis propios
 * números / los de mi equipo / los de toda la organización / un subconjunto
 * puntual ya autorizado" es genérico a cualquier dashboard de KPIs y no
 * necesita extensión por proyecto — lo que varía por proyecto es a qué
 * PERMISO se mapea cada nivel (`KpiDefinition.scopePermissions`), no el
 * vocabulario de niveles en sí.
 */
export type KpiScopeType = "own" | "team" | "org" | "custom";

/**
 * Scope YA RESUELTO — el conjunto cerrado de `subjectId`s cuyos datos entran
 * en el cálculo de un KPI para una request puntual. Es la única forma en que
 * un `KpiDataProvider` recibe "a quién le pertenecen los números": nunca un
 * rol ni un `teamId` crudo sin resolver, para que sea estructuralmente
 * imposible que un provider "interprete de más" un scope (ver
 * `scope/resolve-scope.ts`).
 */
export interface KpiScope {
  type: KpiScopeType;
  /** IDs de usuario incluidos. Para `"own"`, longitud 1 (el propio subject).
   * Un array vacío es válido (ej. un gerente de un equipo sin miembros
   * activos) y debe resultar en un KPI en 0 / sin datos, nunca en un error. */
  subjectIds: readonly string[];
  /** Identificador estable y corto del grupo resuelto (ej. el propio
   * `subjectId` para `"own"`, el `teamId` para `"team"`, el
   * `organizationId` para `"org"`). Usado como parte de la clave de cache
   * (`cache/kpi-cache.ts`) y del nombre de canal de Realtime
   * (`realtime/channel.ts`) — NUNCA para autorizar nada por sí solo. */
  key: string;
}

export type PeriodPreset = "today" | "wtd" | "mtd" | "qtd" | "ytd" | "last_7d" | "last_30d" | "custom";

/**
 * Ventana de tiempo ya resuelta a instantes concretos, más la ventana
 * "anterior" de igual duración usada para calcular la tendencia (ver
 * `compute/comparison.ts` y README §"Decisiones y supuestos" sobre por qué
 * es "período inmediatamente anterior de igual duración" y no "mismo período
 * año anterior").
 */
export interface ResolvedPeriod {
  preset: PeriodPreset;
  /** Inclusive. */
  startIso: string;
  /** Exclusivo — evita doble conteo en el instante límite. */
  endIso: string;
  previousStartIso: string;
  previousEndIso: string;
  /** IANA (ej. "America/Argentina/Buenos_Aires"). Ver limitación documentada
   * en `period/resolve-period.ts` sobre cómo se usa este valor. */
  timeZone: string;
}

/**
 * Definición estática de un KPI, registrada una vez al boot de la app
 * (`registerKpi()`). `TFilters` es el shape (opcional) de filtros
 * adicionales propios de ESE KPI (ej. `{ region?: string }`) — no filtra
 * autorización, solo recorte de negocio dentro de un scope ya autorizado.
 */
export interface KpiDefinition<TFilters = Record<string, never>> {
  /** Identificador estable, ej. "ventas.monto_total". Convención sugerida:
   * `"<dominio>.<metrica>"`, igual criterio que `ActionRef` de
   * security-core y `ReportDefinition.id` de reports-export. */
  id: string;
  label: string;
  description?: string;
  unit: KpiUnit;
  aggregation: AggregationType;
  /** Requerido y validado si `unit === "currency"` (ver `registry/`). ISO 4217. */
  currency?: string;
  /**
   * Mapa de nivel de scope -> permiso requerido en `subject.permissions`
   * para ver el KPI en ese nivel. Un nivel ausente = ese nivel NO existe
   * para este KPI, para nadie (deny-by-default estructural, no solo por
   * falta de permiso puntual). Ej.:
   *   { own: "kpis.ventas.view.own", team: "kpis.ventas.view.team" }
   * — este KPI nunca tiene vista "org" aunque el subject sea super-admin,
   * salvo que el proyecto agregue esa entrada explícitamente.
   */
  scopePermissions: Partial<Record<KpiScopeType, string>>;
  defaultPeriod: PeriodPreset;
  /** Único punto de I/O real de todo el paquete — provisto por la app
   * consumidora (típicamente una función que arma una query a una vista
   * materializada de Postgres, ver `sql/schema.sql`). Recibe el `scope` YA
   * autorizado y NUNCA debe ampliarlo. */
  dataProvider: KpiDataProvider<TFilters>;
  /** Segundos de frescura sugeridos para cache/polling/Realtime. Default:
   * `DEFAULT_KPI_TTL_SECONDS` (ver `cache/kpi-cache.ts`). */
  refreshIntervalSeconds?: number;
}

export interface KpiDataProviderArgs<TFilters> {
  scope: KpiScope;
  period: ResolvedPeriod;
  filters?: TFilters;
}

export interface KpiDataProviderResult {
  value: number;
  /** `null`/`undefined` si no hay período anterior comparable (ej. un KPI
   * nuevo sin histórico) — `computeKpi()` lo trata como "sin tendencia". */
  previousValue?: number | null;
}

export type KpiDataProvider<TFilters = Record<string, never>> = (
  args: KpiDataProviderArgs<TFilters>
) => Promise<KpiDataProviderResult>;

/** Grupo ya resuelto (miembros de un equipo/organización) que la app
 * consumidora provee — este paquete no conoce jerarquías organizacionales,
 * son responsabilidad de `@modulos/user-management` o del propio dominio de
 * la app (ver README, integración). */
export interface ResolvedGroup {
  /** Identificador corto y estable del grupo (`teamId`/`organizationId`). */
  key: string;
  memberIds: readonly string[];
}

export interface ScopeResolverDeps {
  resolveTeamGroup?: (subject: KpiSubject) => Promise<ResolvedGroup>;
  resolveOrgGroup?: (subject: KpiSubject) => Promise<ResolvedGroup>;
}

export interface KpiRequest<TFilters = Record<string, never>> {
  kpiId: string;
  /** Si se omite, se usa el scope MÁS AMPLIO que el subject tenga permitido
   * (ver `scope/resolve-scope.ts`) — nunca el más angosto, para que un
   * gerente que no pasa `requestedScope` vea su equipo por defecto, no solo
   * sus propios números. */
  requestedScope?: KpiScopeType;
  period?: PeriodPreset;
  /** Requerido si `period === "custom"`. */
  customPeriod?: { startIso: string; endIso: string };
  filters?: TFilters;
}

export interface KpiValue {
  kpiId: string;
  value: number;
  previousValue: number | null;
  deltaAbs: number | null;
  deltaPct: number | null;
  trend: TrendDirection;
  unit: KpiUnit;
  currency?: string;
  scope: KpiScope;
  period: ResolvedPeriod;
  computedAt: string;
  /** `true` si el valor vino de cache y ya venció su TTL pero se sirvió
   * igual porque el `dataProvider` falló al refrescar (ver
   * `compute/compute-kpi.ts`, "stale-while-revalidate degradado" en README). */
  stale: boolean;
}

/** Un widget del dashboard: qué KPI muestra y con qué defaults. El layout
 * visual concreto (grilla, breakpoints Tailwind) es responsabilidad de la
 * app consumidora — este tipo solo captura QUÉ se muestra y a qué
 * scope/período por defecto, no CÓMO se dibuja. */
export interface WidgetDefinition {
  id: string;
  kpiId: string;
  title?: string;
  defaultScope?: KpiScopeType;
  defaultPeriod?: PeriodPreset;
  gridArea?: { row: number; col: number; rowSpan?: number; colSpan?: number };
}

export interface DashboardDefinition {
  id: string;
  title: string;
  widgets: readonly WidgetDefinition[];
}
