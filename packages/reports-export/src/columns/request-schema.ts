import { z } from "zod";
import type { ExportFormat } from "../types.js";

export const ALL_EXPORT_FORMATS: readonly ExportFormat[] = ["csv", "xlsx", "pdf"];

/**
 * Construye un schema Zod `.strict()` para validar el INPUT de un pedido de
 * exportación que cruza un borde no confiable (ej. el body de una Server
 * Action). Solo usa `zod` — deliberadamente sin depender de
 * `@modulos/security-core` acá (mismo criterio que el resto del núcleo: ver
 * README §"Decisiones y supuestos", punto 2), para que se pueda construir y
 * reusar este schema también fuera de una Server Action (ej. para validar
 * query params de un endpoint de export por GET).
 *
 * `allowedColumnKeys` debe ser la lista de `key`s de columnas que esta
 * pantalla/endpoint puntual permite seleccionar — normalmente
 * `definition.columns.map(c => c.key)` o un subconjunto más chico si el
 * endpoint no quiere exponer todas las columnas de la definición como
 * elegibles por el cliente.
 */
export function buildExportRequestSchema(
  allowedColumnKeys: readonly string[],
  allowedFormats: readonly ExportFormat[] = ALL_EXPORT_FORMATS
) {
  if (allowedColumnKeys.length === 0) {
    throw new Error("buildExportRequestSchema: allowedColumnKeys no puede estar vacío.");
  }
  if (allowedFormats.length === 0) {
    throw new Error("buildExportRequestSchema: allowedFormats no puede estar vacío.");
  }

  const [firstKey, ...restKeys] = allowedColumnKeys;
  const [firstFormat, ...restFormats] = allowedFormats;

  return z.strictObject({
    format: z.enum([firstFormat, ...restFormats] as [ExportFormat, ...ExportFormat[]]),
    columns: z
      .array(z.enum([firstKey as string, ...restKeys] as [string, ...string[]]))
      .min(1)
      .max(allowedColumnKeys.length)
      .optional(),
  });
}

export type ExportRequestInput = z.infer<ReturnType<typeof buildExportRequestSchema>>;
