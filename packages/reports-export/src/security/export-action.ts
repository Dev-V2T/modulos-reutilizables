import "server-only";
import type { z } from "zod";
import {
  authedAction,
  AppError,
  type ActionDeps,
  type ActionRef,
  type Subject,
  type ErrorCode,
} from "@modulos/security-core";

import type { ExportFormat, ReportDefinition, ExportResult } from "../types.js";
import { ReportExportError, type ReportExportErrorCode } from "../errors.js";
import { exportReport } from "../core/report-builder.js";
import { buildExportRequestSchema } from "../columns/request-schema.js";
import { buildExportAuditMetadata } from "./audit-metadata.js";

/**
 * Mapea `ReportExportErrorCode` (propio, ver `src/errors.ts`) al `ErrorCode`
 * REAL y cerrado de `@modulos/security-core` — mismo criterio y mismo
 * nombre de función que `toSecurityCoreErrorCode()` en
 * `@modulos/notifications/security/authorized-send.ts`. Es el único lugar
 * de este paquete donde se hace esta traducción.
 */
function toSecurityCoreErrorCode(code: ReportExportErrorCode): ErrorCode {
  switch (code) {
    case "UNKNOWN_COLUMN":
    case "EMPTY_COLUMNS":
    case "TOO_MANY_ROWS":
    case "UNSUPPORTED_FORMAT":
      // Los cuatro son, de cara al cliente, "el pedido de export tal como
      // vino no es válido" — ninguno es un problema de autenticación,
      // autorización ni de infraestructura. `TOO_MANY_ROWS` podría
      // discutirse como `RATE_LIMITED`, pero no lo es conceptualmente: no
      // depende de cuántos requests hizo el subject en una ventana de
      // tiempo, sino de la forma de ESTE pedido puntual (demasiadas filas
      // pedidas de una vez) — ver README §"Decisiones y supuestos".
      return "VALIDATION_ERROR";
    default: {
      const _exhaustive: never = code;
      return _exhaustive;
    }
  }
}

export interface ExportActionOutput {
  filename: string;
  mimeType: string;
  rowCount: number;
  format: ExportFormat;
  /** El `Result<T>` de `authedAction()` cruza el borde de una Server Action
   * (serialización RSC) — un `Buffer` no serializa ahí, así que se codifica
   * a base64. La app consumidora lo decodifica del lado del cliente para
   * disparar la descarga (ej. armando un `Blob` a partir del base64). */
  base64: string;
}

export interface ReportExportActionInput {
  format: ExportFormat;
  columns?: string[];
}

export interface CreateReportExportActionConfig<TRow, TResource = undefined> {
  /** `ActionRef` de `security-core`, ej. `"facturas.export"` — debe existir
   * en `subject.permissions` (o resolverse vía una `PolicyFn` registrada
   * para esta acción). */
  action: ActionRef;
  /** Definición de columnas del reporte. Debe ser, de entrada, solo lo que
   * el subject autenticado puede ver — este wrapper NO filtra columnas por
   * subject, solo por lo que el cliente pida dentro de esta lista (ver
   * README). */
  definition: ReportDefinition<TRow>;
  /** Subconjunto de `key`s de `definition.columns` que el cliente puede
   * pedir en `columns`. Default: todas las de `definition`. Útil para
   * exponer un endpoint que permite exportar solo un subconjunto de las
   * columnas de una definición más amplia compartida con otro endpoint. */
  allowedColumnKeys?: readonly string[];
  /** Formatos habilitados para esta acción puntual. Default: los 3. */
  allowedFormats?: readonly ExportFormat[];
  /** Igual contrato que `ActionConfig.loadResource` de `authedAction()`:
   * `undefined` -> `NOT_FOUND` antes de `can()`. Opcional: muchos reportes
   * no operan sobre "un" recurso puntual (ej. "exportar mi propio listado
   * de facturas" no necesita cargar un recurso previo). */
  loadResource?: (input: ReportExportActionInput, subject: Subject) => Promise<TResource | undefined>;
  /** Carga las filas YA autorizadas/filtradas para este subject — la única
   * responsabilidad de autorización de datos real de todo el flujo, y es
   * enteramente de la app consumidora (ej. una query a Supabase con RLS, o
   * un filtro explícito por `subject.id`/organización). Este paquete nunca
   * decide qué filas devolver. */
  loadRows: (input: ReportExportActionInput, resource: TResource, subject: Subject) => Promise<TRow[]>;
  maxRows?: number;
  requireMfa?: boolean;
  mfaFreshnessMs?: number;
  deps?: ActionDeps;
}

/**
 * Envuelve `exportReport()` como una Server Action autorizada de
 * `security-core`: Origin check -> `getUser()` -> Zod `.strict()` (formato +
 * columnas, whitelisteadas contra `allowedColumnKeys`) -> `loadResource()` ->
 * `can()` -> `loadRows()` -> `exportReport()` -> saneo a base64 -> auditoría
 * no-bloqueante (SOLO forma del export, nunca datos) -> `Result<T>`.
 *
 * Usar esto cuando la GENERACIÓN del export debe estar gateada por
 * autorización de usuario y dejar rastro de auditoría (el caso típico: un
 * botón "Exportar" en la UI). Para exports disparados por lógica de
 * servidor sin un usuario autenticado de por medio (ej. un job nocturno que
 * arma un CSV y lo sube a Storage), llamar a `exportReport()` directamente
 * desde `@modulos/reports-export`, sin pasar por este wrapper.
 */
export function createReportExportAction<TRow, TResource = undefined>(
  config: CreateReportExportActionConfig<TRow, TResource>
) {
  const allowedColumnKeys = config.allowedColumnKeys ?? config.definition.columns.map((c) => c.key);
  const schema = buildExportRequestSchema(allowedColumnKeys, config.allowedFormats);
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
          return await exportReport(config.definition, rows, {
            format: input.format,
            columns: input.columns,
            maxRows: config.maxRows,
            generatedBy: subject.email ?? subject.id,
          });
        } catch (e) {
          if (e instanceof ReportExportError) {
            throw new AppError(toSecurityCoreErrorCode(e.code), e.message);
          }
          throw e;
        }
      },
      sanitize: (output) => ({
        filename: output.filename,
        mimeType: output.mimeType,
        rowCount: output.rowCount,
        format: output.format,
        base64: output.buffer.toString("base64"),
      }),
      auditMetadata: (input, output) =>
        buildExportAuditMetadata({
          reportId: config.definition.id,
          format: output.format,
          rowCount: output.rowCount,
          columns: input.columns ?? allowedColumnKeys,
        }),
    },
    config.deps ?? {}
  );

  return (raw: unknown) => action(raw);
}
