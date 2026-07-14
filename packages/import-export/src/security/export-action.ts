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

import type { ExportOptions, ExportResult, ExportTemplate } from "../types.js";
import { ImportExportError, type ImportExportErrorCode } from "../errors.js";
import { exportToCsv } from "../core/csv-exporter.js";
import { buildExportAuditMetadata } from "./audit-metadata.js";
import { buildExportRequestSchema } from "./export-request-schema.js";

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

export type ExportActionInput = { columns?: string[] };

export interface ExportActionOutput {
  filename: string;
  mimeType: string;
  rowCount: number;
  /** Contenido CSV como texto (no binario, a diferencia de
   * `@modulos/reports-export` que además soporta xlsx/pdf) — cruza el
   * borde de la Server Action sin necesidad de codificar a base64. */
  content: string;
}

export interface CreateExportActionConfig<TRow, TResource = undefined> {
  action: ActionRef;
  template: ExportTemplate<TRow>;
  /** Subconjunto de `key`s de `template.columns` que el cliente puede
   * pedir en `columns`. Default: todas las de la plantilla. */
  allowedColumnKeys?: readonly string[];
  loadResource?: (input: ExportActionInput, subject: Subject) => Promise<TResource | undefined>;
  /** Carga las filas YA autorizadas/filtradas para este subject — la única
   * responsabilidad de autorización de datos real de todo el flujo, igual
   * criterio que `@modulos/reports-export`. Este paquete nunca decide qué
   * filas exportar. */
  loadRows: (input: ExportActionInput, resource: TResource, subject: Subject) => Promise<TRow[]>;
  options?: Omit<ExportOptions, "columns">;
  requireMfa?: boolean;
  mfaFreshnessMs?: number;
  deps?: ActionDeps;
}

/**
 * Server Action autorizada que envuelve `exportToCsv()`: Origin check ->
 * `getUser()` -> Zod (columnas whitelisteadas contra `allowedColumnKeys`)
 * -> `loadResource()` -> `can()` -> `loadRows()` -> `exportToCsv()` ->
 * auditoría no-bloqueante (solo forma del export) -> `Result<T>`.
 */
export function createExportAction<TRow, TResource = undefined>(
  config: CreateExportActionConfig<TRow, TResource>
) {
  const allowedColumnKeys = config.allowedColumnKeys ?? config.template.columns.map((c) => c.key);
  const schema = buildExportRequestSchema(allowedColumnKeys);
  type Input = z.infer<typeof schema>;

  const action = authedAction<Input, TResource, ExportResult, ExportActionOutput>(
    {
      action: config.action,
      schema,
      requireMfa: config.requireMfa,
      mfaFreshnessMs: config.mfaFreshnessMs,
      loadResource: config.loadResource,
      handler: async (input, resource, subject) => {
        const rows = await config.loadRows(input, resource, subject);
        try {
          return exportToCsv(config.template, rows, { ...config.options, columns: input.columns });
        } catch (e) {
          if (e instanceof ImportExportError) {
            throw new AppError(toSecurityCoreErrorCode(e.code), e.message);
          }
          throw e;
        }
      },
      sanitize: (output) => ({
        filename: output.filename,
        mimeType: output.mimeType,
        rowCount: output.rowCount,
        content: output.content,
      }),
      auditMetadata: (input, output) =>
        buildExportAuditMetadata({
          templateId: config.template.id,
          rowCount: output.rowCount,
          columns: input.columns ?? allowedColumnKeys,
        }),
    },
    config.deps ?? {}
  );

  return (raw: unknown) => action(raw);
}
