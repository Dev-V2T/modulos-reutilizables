import { z } from "zod";

/**
 * Construye un schema Zod `.strict()` para validar el INPUT de un pedido de
 * export que cruza un borde no confiable (ej. el body de una Server
 * Action). Solo usa `zod` — mismo criterio que
 * `@modulos/reports-export/columns/request-schema.ts`: se puede construir y
 * reusar también fuera de una Server Action.
 *
 * `allowedColumnKeys` debe ser la lista de `key`s de columnas que este
 * endpoint puntual permite seleccionar — normalmente
 * `template.columns.map(c => c.key)` o un subconjunto más chico.
 */
export function buildExportRequestSchema(allowedColumnKeys: readonly string[]) {
  if (allowedColumnKeys.length === 0) {
    throw new Error("buildExportRequestSchema: allowedColumnKeys no puede estar vacío.");
  }

  const [firstKey, ...restKeys] = allowedColumnKeys;

  return z.strictObject({
    columns: z
      .array(z.enum([firstKey as string, ...restKeys] as [string, ...string[]]))
      .min(1)
      .max(allowedColumnKeys.length)
      .optional(),
  });
}

export type ExportRequestInput = z.infer<ReturnType<typeof buildExportRequestSchema>>;
