import { createHash } from "node:crypto";
import { ImportExportError } from "../errors.js";
import type {
  BatchWriter,
  ImportOptions,
  ImportReport,
  ImportTemplate,
  ParsedRow,
  RowError,
} from "../types.js";
import { stripBomAndValidateUtf8 } from "./encoding-guard.js";
import { parseCsv } from "./csv-parser.js";
import { validateRow } from "./row-validator.js";
import { DEFAULT_BATCH_SIZE, DEFAULT_MAX_ERROR_RATE, DEFAULT_MAX_FILE_BYTES, DEFAULT_MAX_ROWS } from "./limits.js";

export interface ImportValidationResult<TRow> extends ImportReport {
  /** Filas que pasaron TODAS las validaciones, listas para `commitImport()`.
   * Nunca se escriben desde acá — `validateImport()` es puro dry-run, no
   * toca ningún `BatchWriter`. */
  rows: ParsedRow<TRow>[];
}

function detectDuplicates<TRow>(
  rows: readonly ParsedRow<TRow>[],
  conflictKeys: readonly (keyof TRow & string)[] | undefined
): RowError[] {
  if (!conflictKeys || conflictKeys.length === 0) return [];

  const seen = new Map<string, number>();
  const errors: RowError[] = [];

  for (const { row, data } of rows) {
    const key = conflictKeys.map((k) => String((data as Record<string, unknown>)[k] ?? "")).join(" ");
    const firstRow = seen.get(key);
    if (firstRow !== undefined) {
      errors.push({
        row,
        code: "DUPLICATE_IN_FILE",
        message: `Fila duplicada de la fila ${firstRow} según la clave ${conflictKeys.join(", ")}.`,
      });
      continue;
    }
    seen.set(key, row);
  }

  return errors;
}

/**
 * Fase 1 del flujo obligatorio de dos fases (ver README
 * §"Flujo obligatorio de dos fases"): decodifica, parsea y valida fila por
 * fila SIN escribir nada. Devuelve un `ImportReport` completo (para
 * mostrarle al usuario qué está mal antes de comprometerse a nada) más las
 * filas ya tipadas que `commitImport()` puede escribir a continuación.
 *
 * Lanza `ImportExportError` (nunca un `RowError`) solo para problemas de
 * ARCHIVO completo: vacío, demasiado grande, demasiadas filas, encoding
 * inválido, columnas requeridas ausentes del header, o columnas
 * desconocidas si `allowUnknownColumns` es `false`. Cualquier otro problema
 * (una celda con el tipo equivocado, un email mal formado, un duplicado
 * interno) es un `RowError` acumulado en el reporte, nunca una excepción.
 */
export function validateImport<TRow>(
  fileBytes: Uint8Array,
  template: ImportTemplate<TRow>,
  options: ImportOptions = {}
): ImportValidationResult<TRow> {
  const maxFileBytes = options.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES;
  if (fileBytes.byteLength > maxFileBytes) {
    throw new ImportExportError("FILE_TOO_LARGE", `El archivo excede el máximo permitido de ${maxFileBytes} bytes.`);
  }

  const sourceFileHash = createHash("sha256").update(fileBytes).digest("hex");

  const text = stripBomAndValidateUtf8(fileBytes);
  const { header, rows: rawRows } = parseCsv(text, options.delimiter ?? ",");

  const maxRows = options.maxRows ?? DEFAULT_MAX_ROWS;
  if (rawRows.length > maxRows) {
    throw new ImportExportError("TOO_MANY_ROWS", `El archivo excede el máximo de ${maxRows} filas de datos.`);
  }

  const declaredHeaders = new Set(template.columns.map((c) => c.header));
  const fileHeaders = new Set(header);

  const missingRequiredHeaders = template.columns
    .filter((c) => c.required && !fileHeaders.has(c.header))
    .map((c) => c.header);
  if (missingRequiredHeaders.length > 0) {
    throw new ImportExportError(
      "MISSING_REQUIRED_COLUMNS",
      `Faltan columnas requeridas en el header: ${missingRequiredHeaders.join(", ")}.`
    );
  }

  if (options.allowUnknownColumns === false) {
    const unknown = header.filter((h) => !declaredHeaders.has(h));
    if (unknown.length > 0) {
      throw new ImportExportError("UNKNOWN_COLUMNS", `El archivo tiene columnas no reconocidas: ${unknown.join(", ")}.`);
    }
  }

  const errors: RowError[] = [];
  const validRows: ParsedRow<TRow>[] = [];

  for (const rawRow of rawRows) {
    const result = validateRow<TRow>(rawRow.raw, template.columns, rawRow.row);
    if (result.ok) {
      validRows.push({ row: rawRow.row, data: result.data });
    } else {
      errors.push(...result.errors);
    }
  }

  const duplicateErrors = detectDuplicates(validRows, template.conflictKeys);
  if (duplicateErrors.length > 0) {
    const duplicateRowNumbers = new Set(duplicateErrors.map((e) => e.row));
    errors.push(...duplicateErrors);
    for (let i = validRows.length - 1; i >= 0; i--) {
      if (duplicateRowNumbers.has(validRows[i]!.row)) {
        validRows.splice(i, 1);
      }
    }
  }

  return {
    totalRows: rawRows.length,
    validRows: validRows.length,
    errorRows: rawRows.length - validRows.length,
    errors,
    committed: false,
    sourceFileHash,
    rows: validRows,
  };
}

/**
 * Fase 2 del flujo obligatorio de dos fases: vuelve a correr
 * `validateImport()` (nunca confía en un resultado de validación calculado
 * en otro momento/proceso — ver README, punto 2) y, si la proporción de
 * filas con error no supera `maxErrorRate`, escribe las filas válidas en
 * lotes de `batchSize` a través del `writer` inyectado por el caller. Las
 * filas inválidas NUNCA se escriben, con o sin `writer` de por medio.
 *
 * Si `writer` rechaza un batch completo (excepción) o reporta errores de
 * escritura puntuales, esos se funden en el reporte final
 * (`code: "WRITE_FAILED"`) y el import CONTINÚA con el siguiente batch —
 * lo ya escrito en batches previos no se revierte (ver README, punto 9,
 * sobre semántica de fallas parciales: este paquete no envuelve todo el
 * import en una única transacción de base de datos, esa decisión queda del
 * lado del `writer`/la app consumidora si la necesita).
 */
export async function commitImport<TRow>(
  fileBytes: Uint8Array,
  template: ImportTemplate<TRow>,
  writer: BatchWriter<TRow>,
  options: ImportOptions = {}
): Promise<ImportReport> {
  const validation = validateImport(fileBytes, template, options);

  const errorRate = validation.totalRows === 0 ? 0 : validation.errorRows / validation.totalRows;
  const maxErrorRate = options.maxErrorRate ?? DEFAULT_MAX_ERROR_RATE;
  if (errorRate > maxErrorRate) {
    throw new ImportExportError(
      "ERROR_RATE_EXCEEDED",
      `El ${(errorRate * 100).toFixed(1)}% de las filas tiene errores (máximo permitido: ${(maxErrorRate * 100).toFixed(1)}%). No se escribió ninguna fila.`
    );
  }

  const batchSize = options.batchSize ?? DEFAULT_BATCH_SIZE;
  let insertedCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  const writeErrors: RowError[] = [];

  for (let i = 0; i < validation.rows.length; i += batchSize) {
    const batch = validation.rows.slice(i, i + batchSize);
    const result = await writer(batch);
    insertedCount += result.insertedCount;
    updatedCount += result.updatedCount;
    skippedCount += result.skippedCount;
    writeErrors.push(...result.errors);
  }

  // Se descarta explícitamente `rows` (las filas ya tipadas) del reporte
  // final: `ImportReport` es lo que cruza hacia auditoría/UI, y nunca debe
  // llevar el contenido de las filas — ver README §"Auditoría".
  const { rows: _rows, ...validationReport } = validation;

  return {
    ...validationReport,
    errors: [...validation.errors, ...writeErrors],
    errorRows: validation.errorRows + writeErrors.length,
    committed: true,
    insertedCount,
    updatedCount,
    skippedCount,
  };
}
