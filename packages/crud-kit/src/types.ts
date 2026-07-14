import type { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ActionDeps, Subject } from "@modulos/security-core";

/**
 * Tipos públicos de crud-kit. Ver README §"Decisiones y supuestos" para el
 * razonamiento detrás de cada restricción (por qué no hay "columna cruda"
 * en ningún lado, por qué el filtro no es un `Record<string, unknown>`
 * genérico, etc.).
 */

export type SortDir = "asc" | "desc";

export type CursorPage<T> = {
  items: T[];
  nextCursor: string | null;
  hasMore: boolean;
};

export type OffsetPage<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
};

/**
 * Preset de orden definido por el MÓDULO consumidor en tiempo de diseño
 * (nunca por el cliente). `cursorKey` es el par de columnas (columna
 * primaria del orden + desempate único, típicamente `id`) usado para
 * construir y decodificar el cursor de paginación keyset — ver
 * `pagination/cursor.ts`.
 */
export type SortPreset = {
  column: string;
  dir: SortDir;
  cursorKey: readonly [string, string];
};

export type PaginationInput =
  | { mode: "cursor"; cursor?: string; limit?: number }
  | { mode: "offset"; page?: number; pageSize?: number };

export type ListInput<TFilter> = {
  filter?: TFilter;
  /** Key de un preset en `sortPresets`, nunca un nombre de columna. */
  sort?: string;
  pagination: PaginationInput;
};

/**
 * Contexto que recibe `loadResource` del módulo: el mismo `supabase` (con
 * RLS aplicado por la sesión del subject) que usa el resto del handler, el
 * `subject` autenticado y un timestamp de request. Nunca se le pasa al
 * módulo un query builder ya armado por crud-kit: `loadResource` es 100%
 * código del módulo, revisado en PR (mismo principio que `applyFilter`).
 */
export type LoadResourceCtx = {
  supabase: SupabaseClient;
  subject: Subject;
  now: Date;
};

/**
 * Metadata de auditoría adicional por operación. crud-kit YA adjunta una
 * metadata base (típicamente `{ id }`) en cada operación sin necesidad de
 * configurar nada: `authedAction()` audita SIEMPRE, no es opt-in. Estos
 * callbacks solo permiten ENRIQUECER esa metadata (nunca reemplazan el
 * `action` auditado, que siempre es `"<resource>:<verbo>"`).
 */
export type AuditConfig<TCreate, TUpdate extends { id: string }, TFilter, TDto> = {
  create?: (input: TCreate, output: TDto, subject: Subject) => Record<string, unknown>;
  get?: (input: { id: string }, output: TDto, subject: Subject) => Record<string, unknown>;
  list?: (
    input: ListInput<TFilter>,
    output: CursorPage<TDto> | OffsetPage<TDto>,
    subject: Subject
  ) => Record<string, unknown>;
  update?: (input: TUpdate, output: TDto, subject: Subject) => Record<string, unknown>;
  delete?: (input: { id: string }, output: { id: string }, subject: Subject) => Record<string, unknown>;
};

export type CrudResourceConfig<
  TCreate,
  TUpdate extends { id: string },
  TFilter,
  TResource,
  TDto,
> = {
  /**
   * Nombre del recurso. Las acciones auditadas/autorizadas se derivan
   * literalmente como `"<resource>:create"`, `"<resource>:read"`,
   * `"<resource>:update"`, `"<resource>:delete"` — deben coincidir
   * exactamente con los strings en `subject.permissions` (mismo formato
   * plano que usa `can()` de security-core; no hay namespacing implícito).
   */
  resource: string;
  /** Tabla Postgres (expuesta por PostgREST) sobre la que operan las acciones. */
  table: string;

  /**
   * Columnas EXPLÍCITAS del DTO devuelto por get/list/create/update. Nunca
   * `"*"` — `buildSelect()` lo rechaza en construcción, no en runtime.
   * Se recomienda (no se fuerza) incluir `"id"`.
   */
  dto: readonly string[];
  /**
   * Columnas mínimas que el módulo necesita para evaluar la PolicyFn ABAC
   * de `get`/`update`/`remove`. crud-kit NO arma la query de `loadResource`
   * (eso es 100% del módulo, vía el campo `loadResource` de abajo): este
   * campo es documentación/contrato para quien escribe esa query, y
   * crud-kit solo valida que no venga vacío.
   */
  resourceColumns: readonly string[];

  schemas: {
    /** `.strict()` — responsabilidad del módulo (ver README, mass-assignment). */
    create: z.ZodType<TCreate>;
    /** `.strict()`, incluye `{ id }`. */
    update: z.ZodType<TUpdate>;
    /** `.strict()`, opcional. Si se omite, `list` solo acepta `filter` ausente. */
    filter?: z.ZodType<TFilter>;
    /** Default: `z.strictObject({ id: z.uuid() })`. */
    id?: z.ZodType<{ id: string }>;
  };

  /** Presets de orden que el MÓDULO define. Debe tener al menos una entrada. */
  sortPresets: Record<string, SortPreset>;
  /** Debe ser una key presente en `sortPresets`. */
  defaultSort: string;

  /** Default `{ default: 20, max: 100 }`. */
  pageSize?: { default: number; max: number };

  /**
   * Obtiene el cliente Supabase a usar para esta invocación. Costura
   * inyectable (igual espíritu que `ActionDeps` de security-core): en
   * producción normalmente cierra sobre `createSupabaseServerClient()`
   * de `@modulos/security-core/auth` (o un cliente admin, si la entidad
   * lo requiere); en tests, un fake in-memory (ver tests/fixtures).
   * crud-kit NUNCA crea un cliente Supabase por su cuenta.
   */
  getSupabase: (subject: Subject) => SupabaseClient | Promise<SupabaseClient>;

  /**
   * Carga el recurso objetivo (por id) para la condición ABAC de
   * get/update/remove. Devuelve la forma mínima que evalúan las
   * `PolicyFn` del módulo. Si el recurso no existe, debe devolver
   * `undefined` (authedAction lo traduce a NOT_FOUND automáticamente).
   */
  loadResource: (id: string, ctx: LoadResourceCtx) => Promise<TResource | undefined>;

  /**
   * Traduce el filtro tipado del módulo a llamadas reales del query
   * builder (`.eq`, `.ilike`, `.gte`, ...). crud-kit nunca arma un filtro
   * genérico campo→columna: ese es precisamente el vector que se busca
   * evitar (ver README §3). Requerido si `schemas.filter` está presente
   * (y viceversa) — se valida en construcción.
   */
  applyFilter?: (qb: SupabaseQueryBuilder, filter: TFilter) => SupabaseQueryBuilder;

  audit?: AuditConfig<TCreate, TUpdate, TFilter, TDto>;

  /**
   * Costura de testing: permite inyectar `getCurrentUser`/`auditSink` de
   * security-core (ver `@modulos/security-core/testing`) para testear la
   * lógica de authedAction sin un runtime de Next.js real. En producción
   * se omite y usa los defaults reales de security-core.
   */
  deps?: ActionDeps;
};

/**
 * Query builder de Supabase-js. Se tipa como `any` deliberadamente: el
 * builder real (`PostgrestFilterBuilder<...>`) es un tipo genérico
 * fuertemente ligado al schema de la tabla, que crud-kit no conoce (y no
 * necesita conocer, porque nunca inspecciona ni construye filtros él
 * mismo — solo lo pasa a través de `applyFilter`, que es código del
 * módulo). Encadenar `.eq()/.ilike()/...` sobre este valor sigue estando
 * completamente tipado del lado de supabase-js dentro de `applyFilter`.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type SupabaseQueryBuilder = any;

export type CrudResource<TDto, TFilter> = {
  create: (raw: unknown) => Promise<import("@modulos/security-core").Result<TDto>>;
  get: (raw: unknown) => Promise<import("@modulos/security-core").Result<TDto>>;
  list: (
    raw: unknown
  ) => Promise<import("@modulos/security-core").Result<CursorPage<TDto> | OffsetPage<TDto>>>;
  update: (raw: unknown) => Promise<import("@modulos/security-core").Result<TDto>>;
  remove: (raw: unknown) => Promise<import("@modulos/security-core").Result<{ id: string }>>;
  /** Reservado para uso futuro (ej. exponer un parser de filtro validado). No usado en v0.1. */
  __filterBrand?: TFilter;
};
