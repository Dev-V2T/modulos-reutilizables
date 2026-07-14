import { z } from "zod";
import type { ZodType } from "zod";

/**
 * Construye el esquema Zod `.strict()` para validar un `KpiRequest` que
 * llega desde un cliente no confiable (mismo criterio anti mass-assignment
 * que el resto del monorepo — ver `security-core/validation/zod-helpers.ts`
 * y `reports-export/columns/request-schema.ts#buildExportRequestSchema`).
 *
 * `kpiIds`/`allowedScopes`/`allowedPresets` son whitelists ESTRUCTURALES
 * (qué formas de pedido son sintácticamente válidas para este endpoint) —
 * NO deciden autorización; `resolveKpiScope()` es quien deniega por
 * permiso. Pedir un `kpiId` fuera de la lista, o un scope/preset no
 * habilitado para ESTE endpoint puntual, falla acá con `VALIDATION_ERROR`
 * antes de llegar a `computeKpi()`.
 *
 * `filtersSchema` es opcional y propio de cada KPI: si se omite, se usa
 * `z.object({}).strict()` (sin filtros permitidos) en vez de aceptar
 * cualquier objeto — un endpoint que no declara filtros explícitamente no
 * debería aceptar ninguno "por si acaso".
 */
export function buildKpiRequestSchema<TFilters extends Record<string, unknown> = Record<string, never>>(
  kpiIds: readonly [string, ...string[]],
  options: {
    allowedScopes?: readonly ["own" | "team" | "org", ...("own" | "team" | "org")[]];
    allowedPresets?: readonly [
      "today" | "wtd" | "mtd" | "qtd" | "ytd" | "last_7d" | "last_30d" | "custom",
      ...("today" | "wtd" | "mtd" | "qtd" | "ytd" | "last_7d" | "last_30d" | "custom")[],
    ];
    filtersSchema?: ZodType<TFilters>;
  } = {}
) {
  const scopeEnum = options.allowedScopes ?? (["own", "team", "org"] as const);
  const presetEnum =
    options.allowedPresets ?? (["today", "wtd", "mtd", "qtd", "ytd", "last_7d", "last_30d", "custom"] as const);
  const filtersSchema = options.filtersSchema ?? (z.object({}).strict() as unknown as ZodType<TFilters>);

  return z
    .object({
      kpiId: z.enum(kpiIds),
      requestedScope: z.enum(scopeEnum).optional(),
      period: z.enum(presetEnum).optional(),
      customPeriod: z
        .object({
          startIso: z.string().datetime(),
          endIso: z.string().datetime(),
        })
        .strict()
        .optional(),
      filters: filtersSchema.optional(),
    })
    .strict()
    .superRefine((val, ctx) => {
      if (val.period === "custom" && !val.customPeriod) {
        ctx.addIssue({
          code: "custom",
          path: ["customPeriod"],
          message: 'customPeriod es requerido cuando period === "custom".',
        });
      }
    });
}
