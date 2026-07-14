import type { ExportFormat, ExportOptions, ExportResult, ReportDefinition } from "../types.js";
import { ReportExportError } from "../errors.js";
import { selectColumns } from "../columns/select-columns.js";
import { buildCsv } from "../csv/csv-writer.js";
import { buildExcelBuffer } from "../excel/excel-writer.js";
import { buildPdfBuffer } from "../pdf/pdf-table-writer.js";
import { DEFAULT_MAX_ROWS } from "./limits.js";
import { buildFilename } from "./filename.js";
import { DEFAULT_LOCALE } from "../formatters/index.js";

export const MIME_TYPES: Record<ExportFormat, string> = {
  csv: "text/csv; charset=utf-8",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
};

/**
 * Punto de entrada principal del paquete: toma una `ReportDefinition` (ya
 * autorizada — ver README) + el array de filas (ya autorizado/filtrado por
 * quien llama) + opciones, y devuelve el buffer del documento exportado más
 * su metadata (nombre de archivo, mime type, cantidad de filas).
 *
 * Pasos: seleccionar columnas (whitelist contra la definición) -> aplicar el
 * techo de filas por formato -> despachar al writer correspondiente.
 *
 * Puede lanzar `ReportExportError` (`EMPTY_COLUMNS`, `UNKNOWN_COLUMN`,
 * `TOO_MANY_ROWS`, `UNSUPPORTED_FORMAT`) — nunca envuelve el resultado en un
 * `Result<T>` propio: eso es responsabilidad de quien llama, si lo necesita
 * (ver `src/security/export-action.ts`, que sí cruza un borde de Server
 * Action y traduce estos errores al `Result`/`ErrorCode` de
 * `@modulos/security-core`).
 */
export async function exportReport<TRow>(
  definition: ReportDefinition<TRow>,
  rows: readonly TRow[],
  options: ExportOptions
): Promise<ExportResult> {
  const format = options.format;
  const columns = selectColumns(definition.columns, options.columns);

  const maxRows = options.maxRows ?? DEFAULT_MAX_ROWS[format];
  if (rows.length > maxRows) {
    throw new ReportExportError(
      "TOO_MANY_ROWS",
      `Se solicitaron ${rows.length} filas; el máximo permitido para el formato "${format}" es ${maxRows}.`,
      { requested: rows.length, max: maxRows, format }
    );
  }

  const locale = options.locale ?? definition.locale ?? DEFAULT_LOCALE;
  const generatedAt = options.generatedAt ?? new Date();

  let buffer: Buffer;
  switch (format) {
    case "csv":
      buffer = Buffer.from(buildCsv(columns, rows, { locale }), "utf8");
      break;

    case "xlsx":
      buffer = await buildExcelBuffer(columns, rows, {
        locale,
        title: definition.title,
        generatedAt,
        generatedBy: options.generatedBy,
      });
      break;

    case "pdf":
      buffer = await buildPdfBuffer(columns, rows, {
        locale,
        title: definition.title,
        generatedAt,
        generatedBy: options.generatedBy,
      });
      break;

    default: {
      const _exhaustive: never = format;
      throw new ReportExportError("UNSUPPORTED_FORMAT", `Formato no soportado: "${String(_exhaustive)}".`);
    }
  }

  return {
    buffer,
    filename: buildFilename(options.filenamePrefix ?? definition.title, format, generatedAt),
    mimeType: MIME_TYPES[format],
    rowCount: rows.length,
    format,
  };
}
