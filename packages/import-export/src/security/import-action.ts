import "server-only";
import { z } from "zod";
import {
  authedAction,
  AppError,
  type ActionDeps,
  type ActionRef,
  type Subject,
  type ErrorCode,
} from "@modulos/security-core";

import type { BatchWriter, ImportOptions, ImportReport, ImportTemplate } from "../types.js";
import { ImportExportError, type ImportExportErrorCode } from "../errors.js";
import { validateImport, commitImport } from "../core/csv-importer.js";
import { buildImportAuditMetadata } from "./audit-metadata.js";

/**
 * Mapea `ImportExportErrorCode` (propio, ver `src/errors.ts`) al `ErrorCode`
 * real y cerrado de `@modulos/security-core` — mismo criterio y mismo
 * nombre de función que `toSecurityCoreErrorCode()` en
 * `@modulos/reports-export/security/export-action.ts`. Todos mapean a
 * `VALIDATION_ERROR`: ninguno es un problema de autenticación,
 * autorización ni de infraestructura — todos describen "el archivo tal
 * como vino no es procesable", incluida `ERROR_RATE_EXCEEDED` (depende de
 * la forma de ESTE archivo puntual, no de cuántos requests hizo el subject
 * en una ventana de tiempo, así que no es `RATE_LIMITED`).
 */
function toSecurityCoreErrorCode(code: ImportExportErrorCode): ErrorCode {
  switch (code) {
    case "EMPTY_FILE":
    case "FILE_TOO_LARGE":
    case "TOO_MANY_ROWS":
    case "INVALID_ENCODING":
    case "MALFORMED_CSV":
    case "MISSING_REQUIRED_COLUMNS":
    case "UNKNOWN_COLUMNS":
    case "ERROR_RATE_EXCEEDED":
    case "EMPTY_COLUMNS":
    case "UNKNOWN_EXPORT_COLUMN":
      return "VALIDATION_ERROR";
    default: {
      const _exhaustive: never = code;
      return _exhaustive;
    }
  }
}

/** El archivo cruza el borde de la Server Action codificado en base64 (un
 * `File`/`Buffer` no serializa en RSC) — mismo criterio que
 * `ExportActionOutput.base64` en `@modulos/reports-export`. Límite de
 * tamaño real (`ImportOptions.maxFileBytes`) se aplica DESPUÉS de decodificar,
 * dentro de `validateImport()` — este schema solo exige que el string no
 * esté vacío. */
const importInputSchema = z.strictObject({
  fileBase64: z.string().min(1),
});

export type ImportActionInput = z.infer<typeof importInputSchema>;
export type ImportActionOutput = ImportReport;

export interface CreateImportValidateActionConfig<TRow, TResource = undefined> {
  action: ActionRef;
  template: ImportTemplate<TRow>;
  options?: ImportOptions;
  /** Igual contrato que `loadResource` de `authedAction()`. Muchos imports
   * no operan sobre "un" recurso puntual previo (ej. "importar contactos a
   * mi propia organización" ya se resuelve con `subject`), por eso es
   * opcional. */
  loadResource?: (input: ImportActionInput, subject: Subject) => Promise<TResource | undefined>;
  requireMfa?: boolean;
  mfaFreshnessMs?: number;
  deps?: ActionDeps;
}

/**
 * Server Action autorizada para la FASE 1 (dry-run): Origin check ->
 * `getUser()` -> Zod -> `loadResource()` -> `can()` -> `validateImport()`
 * (parsea + valida fila por fila, NUNCA escribe) -> auditoría no-bloqueante
 * (solo tally de errores, nunca su texto — ver `audit-metadata.ts`) ->
 * `Result<ImportReport>`.
 *
 * Pensada para gatear con un `ActionRef` (y por lo tanto una `PolicyFn`/rol)
 * MENOS restrictivo que `createImportCommitAction` — ver README §"Quién
 * tiene permiso de importar". Sin `requireMfa` por defecto: no muta nada.
 */
export function createImportValidateAction<TRow, TResource = undefined>(
  config: CreateImportValidateActionConfig<TRow, TResource>
) {
  const action = authedAction<ImportActionInput, TResource, ImportReport, ImportActionOutput>(
    {
      action: config.action,
      schema: importInputSchema,
      requireMfa: config.requireMfa,
      mfaFreshnessMs: config.mfaFreshnessMs,
      loadResource: config.loadResource,
      handler: async (input) => {
        const fileBytes = Buffer.from(input.fileBase64, "base64");
        try {
          const { rows: _rows, ...report } = validateImport(fileBytes, config.template, config.options);
          return report;
        } catch (e) {
          if (e instanceof ImportExportError) {
            throw new AppError(toSecurityCoreErrorCode(e.code), e.message);
          }
          throw e;
        }
      },
      auditMetadata: (_input, output) => buildImportAuditMetadata({ templateId: config.template.id, report: output }),
    },
    config.deps ?? {}
  );

  return (raw: unknown) => action(raw);
}

export interface CreateImportCommitActionConfig<TRow, TResource = undefined> {
  action: ActionRef;
  template: ImportTemplate<TRow>;
  /** La única forma en que este flujo toca una base de datos — ver
   * `types.ts` (`BatchWriter`) y README §"Validaciones anti-inyección y
   * anti-corrupción", punto 5. */
  writer: BatchWriter<TRow>;
  options?: ImportOptions;
  loadResource?: (input: ImportActionInput, subject: Subject) => Promise<TResource | undefined>;
  /** Default `true`: a diferencia de la validación (que no muta nada),
   * CONFIRMAR una escritura masiva es una mutación amplia — ver README
   * §"Quién tiene permiso de importar". Pasar `false` explícitamente si la
   * app consumidora tiene una razón documentada para no exigirlo. */
  requireMfa?: boolean;
  mfaFreshnessMs?: number;
  deps?: ActionDeps;
}

/**
 * Server Action autorizada para la FASE 2 (commit): vuelve a correr
 * `validateImport()` internamente (nunca confía en un reporte de
 * validación de una invocación anterior — ver README, punto 2) y, si pasa
 * el umbral de error, escribe en lotes vía `writer`. Requiere MFA fresco
 * por defecto.
 */
export function createImportCommitAction<TRow, TResource = undefined>(
  config: CreateImportCommitActionConfig<TRow, TResource>
) {
  const action = authedAction<ImportActionInput, TResource, ImportReport, ImportActionOutput>(
    {
      action: config.action,
      schema: importInputSchema,
      requireMfa: config.requireMfa ?? true,
      mfaFreshnessMs: config.mfaFreshnessMs,
      loadResource: config.loadResource,
      handler: async (input) => {
        const fileBytes = Buffer.from(input.fileBase64, "base64");
        try {
          return await commitImport(fileBytes, config.template, config.writer, config.options);
        } catch (e) {
          if (e instanceof ImportExportError) {
            throw new AppError(toSecurityCoreErrorCode(e.code), e.message);
          }
          throw e;
        }
      },
      auditMetadata: (_input, output) => buildImportAuditMetadata({ templateId: config.template.id, report: output }),
    },
    config.deps ?? {}
  );

  return (raw: unknown) => action(raw);
}
