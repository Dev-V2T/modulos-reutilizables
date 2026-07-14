import { z } from "zod";
import { AppError, authedAction, type ActionDeps, type Subject } from "@modulos/security-core";

import type {
  CrudResource,
  CrudResourceConfig,
  CursorPage,
  OffsetPage,
  SupabaseQueryBuilder,
} from "./types.js";
import { buildSelect } from "./query/select.js";
import { assertValidSortConfig, resolveSortPreset } from "./query/sort.js";
import { clampPage, clampPageSize, offsetRange, type PageSizeOptions } from "./pagination/offset.js";
import { decodeCursor, paginateKeyset, type KeysetRunner } from "./pagination/cursor.js";

const DEFAULT_PAGE_SIZE: PageSizeOptions = { default: 20, max: 100 };

/** Default: `z.strictObject({ id: z.uuid() })`. Ver README §"Decisiones y supuestos". */
function defaultIdSchema() {
  return z.strictObject({ id: z.uuid({ message: "Identificador inválido." }) });
}

function extractId(output: unknown): string | undefined {
  if (output !== null && typeof output === "object" && "id" in output) {
    const id = (output as { id?: unknown }).id;
    return typeof id === "string" ? id : undefined;
  }
  return undefined;
}

/** Combina la metadata de auditoría BASE (siempre presente) con la del módulo (opcional, enriquece). */
function composeAuditMetadata<TIn, TOut>(
  base: (input: TIn, output: TOut) => Record<string, unknown>,
  extra?: (input: TIn, output: TOut, subject: Subject) => Record<string, unknown>
) {
  return (input: TIn, output: TOut, subject: Subject): Record<string, unknown> => ({
    ...base(input, output),
    ...(extra ? extra(input, output, subject) : {}),
  });
}

/**
 * Factory CRUD genérico. Ver documento de diseño / README para el
 * razonamiento completo. Resumen de las garantías que NO se aflojan acá:
 *
 *  - Nunca `select('*')`: `buildSelect(config.dto)` es la única fuente del
 *    string de `select()`, validada en construcción.
 *  - Nunca una columna de orden ni de filtro llega desde el cliente sin
 *    pasar por una allowlist (`sortPresets`) o código escrito a mano
 *    (`applyFilter`) — ver `query/sort.ts` y este archivo.
 *  - `create/list/get/update/remove` pasan TODOS por `authedAction()` de
 *    `@modulos/security-core`: Origin check → getUser → Zod `.strict()` →
 *    loadResource → `can()` → handler → sanitize → auditoría no-bloqueante
 *    → `Result<T>`. crud-kit no reimplementa ni una sola de esas capas.
 *  - `update`/`remove` verifican que la mutación afectó una fila real
 *    (`.maybeSingle()` + chequeo de `null`) en vez de asumir éxito solo
 *    porque Postgres no devolvió `error` — una fila silenciosamente
 *    filtrada por RLS concurrente se reporta como `NOT_FOUND`, no como
 *    éxito fantasma.
 */
export function createCrudResource<
  TCreate,
  TUpdate extends { id: string },
  TDto,
  TResource = undefined,
  TFilter = Record<string, never>,
>(config: CrudResourceConfig<TCreate, TUpdate, TFilter, TResource, TDto>): CrudResource<TDto, TFilter> {
  // ---- Validación de configuración: falla en construcción, no en request ----
  const select = buildSelect(config.dto);
  assertValidSortConfig(config.sortPresets, config.defaultSort, config.resource);

  if (!config.resource || config.resource.trim() === "") {
    throw new Error('[crud-kit] `resource` no puede estar vacío.');
  }
  if (!config.table || config.table.trim() === "") {
    throw new Error(`[crud-kit] "${config.resource}": \`table\` no puede estar vacío.`);
  }
  if (!config.resourceColumns || config.resourceColumns.length === 0) {
    throw new Error(
      `[crud-kit] "${config.resource}": \`resourceColumns\` no puede estar vacío (documenta qué carga \`loadResource\`).`
    );
  }
  if (config.applyFilter && !config.schemas.filter) {
    throw new Error(
      `[crud-kit] "${config.resource}": se proveyó \`applyFilter\` sin \`schemas.filter\`. Definí un schema ` +
        "\`.strict()\` para el filtro, o quitá `applyFilter`."
    );
  }
  if (config.schemas.filter && !config.applyFilter) {
    throw new Error(
      `[crud-kit] "${config.resource}": se proveyó \`schemas.filter\` sin \`applyFilter\`: el filtro nunca ` +
        "se aplicaría a la query. Definí `applyFilter`, o quitá `schemas.filter`."
    );
  }

  const pageSizeOpts: PageSizeOptions = config.pageSize ?? DEFAULT_PAGE_SIZE;
  const idSchema = config.schemas.id ?? defaultIdSchema();
  const sortKeys = Object.keys(config.sortPresets) as [string, ...string[]];
  const sortEnum = z.enum(sortKeys);
  const filterFieldSchema = config.schemas.filter ?? z.strictObject({});

  const paginationSchema = z.discriminatedUnion("mode", [
    z.strictObject({
      mode: z.literal("cursor"),
      cursor: z.string().min(1).optional(),
      limit: z.coerce.number().int().min(1).max(pageSizeOpts.max).optional(),
    }),
    z.strictObject({
      mode: z.literal("offset"),
      page: z.coerce.number().int().min(1).optional(),
      pageSize: z.coerce.number().int().min(1).max(pageSizeOpts.max).optional(),
    }),
  ]);

  const listInputSchema = z.strictObject({
    filter: filterFieldSchema.optional(),
    sort: sortEnum.optional(),
    pagination: paginationSchema,
  });

  type ListInputParsed = z.infer<typeof listInputSchema>;

  const actionRefs = {
    create: `${config.resource}:create`,
    read: `${config.resource}:read`,
    update: `${config.resource}:update`,
    delete: `${config.resource}:delete`,
  } as const;

  const deps: ActionDeps = config.deps ?? {};

  /**
   * Adapta `config.loadResource` (que quiere `{supabase, subject, now}`) a
   * la firma real de `loadResource` de `authedAction()`, que solo recibe
   * `(input, subject)`. crud-kit resuelve el cliente Supabase ACÁ mismo,
   * vía `config.getSupabase(subject)`, antes de invocar al módulo.
   */
  async function loadResourceAdapter(
    input: { id: string },
    subject: Subject
  ): Promise<TResource | undefined> {
    const supabase = await config.getSupabase(subject);
    return config.loadResource(input.id, { supabase, subject, now: new Date() });
  }

  // ---------------------------------------------------------------- create
  const createAction = authedAction<TCreate, undefined, TDto>(
    {
      action: actionRefs.create,
      schema: config.schemas.create,
      auditMetadata: composeAuditMetadata<TCreate, TDto>(
        (_input, output) => ({ id: extractId(output) }),
        config.audit?.create
      ),
      handler: async (input, _resource, subject) => {
        const supabase = await config.getSupabase(subject);
        const { data, error } = await supabase
          .from(config.table)
          .insert(input as Record<string, unknown>)
          .select(select)
          .single();
        if (error) throw error;
        return data as TDto;
      },
    },
    deps
  );

  // ------------------------------------------------------------------- get
  const getAction = authedAction<{ id: string }, TResource, TDto>(
    {
      action: actionRefs.read,
      schema: idSchema,
      loadResource: loadResourceAdapter,
      auditMetadata: composeAuditMetadata<{ id: string }, TDto>(
        (input) => ({ id: input.id }),
        config.audit?.get
      ),
      handler: async (input, _resource, subject) => {
        const supabase = await config.getSupabase(subject);
        const { data, error } = await supabase
          .from(config.table)
          .select(select)
          .eq("id", input.id)
          .maybeSingle();
        if (error) throw error;
        if (!data) throw new AppError("NOT_FOUND");
        return data as TDto;
      },
    },
    deps
  );

  // ------------------------------------------------------------------ list
  const listAction = authedAction<ListInputParsed, undefined, CursorPage<TDto> | OffsetPage<TDto>>(
    {
      action: actionRefs.read,
      schema: listInputSchema,
      auditMetadata: composeAuditMetadata<ListInputParsed, CursorPage<TDto> | OffsetPage<TDto>>(
        (input) => ({ mode: input.pagination.mode, sort: input.sort ?? config.defaultSort }),
        config.audit?.list as
          | ((
              input: ListInputParsed,
              output: CursorPage<TDto> | OffsetPage<TDto>,
              subject: Subject
            ) => Record<string, unknown>)
          | undefined
      ),
      handler: async (input, _resource, subject) => {
        const supabase = await config.getSupabase(subject);
        const preset = resolveSortPreset(config.sortPresets, input.sort, config.defaultSort);

        function baseQuery(opts?: { count?: "exact" }): SupabaseQueryBuilder {
          let qb: SupabaseQueryBuilder = supabase.from(config.table).select(select, opts);
          if (config.applyFilter && input.filter !== undefined) {
            qb = config.applyFilter(qb, input.filter as TFilter);
          }
          return qb;
        }

        if (input.pagination.mode === "offset") {
          const page = clampPage(input.pagination.page);
          const pageSize = clampPageSize(input.pagination.pageSize, pageSizeOpts);
          const { from, to } = offsetRange(page, pageSize);

          const { data, error, count } = await baseQuery({ count: "exact" })
            .order(preset.column, { ascending: preset.dir === "asc" })
            .order(preset.cursorKey[1], { ascending: preset.dir === "asc" })
            .range(from, to);
          if (error) throw error;

          const offsetPage: OffsetPage<TDto> = {
            items: (data ?? []) as TDto[],
            total: count ?? 0,
            page,
            pageSize,
          };
          return offsetPage;
        }

        const limit = clampPageSize(input.pagination.limit, pageSizeOpts);
        const cursorValues = input.pagination.cursor ? decodeCursor(input.pagination.cursor) : undefined;

        const runner: KeysetRunner<TDto> = {
          async queryFirst(n) {
            const { data, error } = await baseQuery()
              .order(preset.column, { ascending: preset.dir === "asc" })
              .order(preset.cursorKey[1], { ascending: preset.dir === "asc" })
              .limit(n);
            if (error) throw error;
            return (data ?? []) as TDto[];
          },
          async queryTie(val1, val2, n) {
            let qb = baseQuery().eq(preset.column, val1);
            qb = preset.dir === "asc" ? qb.gt(preset.cursorKey[1], val2) : qb.lt(preset.cursorKey[1], val2);
            const { data, error } = await qb
              .order(preset.cursorKey[1], { ascending: preset.dir === "asc" })
              .limit(n);
            if (error) throw error;
            return (data ?? []) as TDto[];
          },
          async queryRest(val1, n) {
            let qb = baseQuery();
            qb = preset.dir === "asc" ? qb.gt(preset.column, val1) : qb.lt(preset.column, val1);
            const { data, error } = await qb
              .order(preset.column, { ascending: preset.dir === "asc" })
              .order(preset.cursorKey[1], { ascending: preset.dir === "asc" })
              .limit(n);
            if (error) throw error;
            return (data ?? []) as TDto[];
          },
        };

        return await paginateKeyset<TDto>(runner, cursorValues, limit, preset);
      },
    },
    deps
  );

  // ---------------------------------------------------------------- update
  const updateAction = authedAction<TUpdate, TResource, TDto>(
    {
      action: actionRefs.update,
      schema: config.schemas.update,
      loadResource: (input, subject) => loadResourceAdapter({ id: input.id }, subject),
      auditMetadata: composeAuditMetadata<TUpdate, TDto>((input) => ({ id: input.id }), config.audit?.update),
      handler: async (input, _resource, subject) => {
        const supabase = await config.getSupabase(subject);
        // El id identifica la fila; el resto es el patch. Campos gobernados
        // por la BD (estado, creado_por, ...) nunca están en `schemas.update`
        // (.strict()), así que jamás llegan acá — anti mass-assignment.
        const patch: Record<string, unknown> = { ...(input as unknown as Record<string, unknown>) };
        delete patch.id;

        const { data, error } = await supabase
          .from(config.table)
          .update(patch)
          .eq("id", input.id)
          .select(select)
          .maybeSingle();
        if (error) throw error;
        if (!data) throw new AppError("NOT_FOUND");
        return data as TDto;
      },
    },
    deps
  );

  // ---------------------------------------------------------------- remove
  const removeAction = authedAction<{ id: string }, TResource, { id: string }>(
    {
      action: actionRefs.delete,
      schema: idSchema,
      loadResource: loadResourceAdapter,
      auditMetadata: composeAuditMetadata<{ id: string }, { id: string }>(
        (input) => ({ id: input.id }),
        config.audit?.delete
      ),
      handler: async (input, _resource, subject) => {
        const supabase = await config.getSupabase(subject);
        // `.select("id").maybeSingle()` sobre el propio delete: si RLS
        // filtró la fila en silencio (0 filas afectadas, sin `error`), lo
        // detectamos acá y respondemos NOT_FOUND en vez de un éxito
        // fantasma.
        const { data, error } = await supabase
          .from(config.table)
          .delete()
          .eq("id", input.id)
          .select("id")
          .maybeSingle();
        if (error) throw error;
        if (!data) throw new AppError("NOT_FOUND");
        return { id: input.id };
      },
    },
    deps
  );

  return {
    create: (raw: unknown) => createAction(raw),
    get: (raw: unknown) => getAction(raw),
    list: (raw: unknown) => listAction(raw),
    update: (raw: unknown) => updateAction(raw),
    remove: (raw: unknown) => removeAction(raw),
  };
}
