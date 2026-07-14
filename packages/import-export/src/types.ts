/**
 * Contrato público de `import-export`. Deliberadamente NO conoce Supabase,
 * RLS, ni ningún modelo de autorización propio: la ESCRITURA real de filas
 * válidas la hace un `BatchWriter<TRow>` inyectado por quien llama (ej. un
 * `upsert()` de `@supabase/supabase-js` con RLS activo), igual criterio que
 * `@modulos/reports-export` recibe `rows` ya resuelto por el caller. Este
 * paquete nunca arma SQL a partir de valores del CSV — ver README
 * §"Validaciones anti-inyección y anti-corrupción", punto 5.
 */

// ---------------------------------------------------------------------------
// Import — definición de plantilla y mapeo de columnas
// ---------------------------------------------------------------------------

/** Tipo de dato declarado para una columna del CSV. Determina la coerción
 * base aplicada por `core/row-validator.ts` ANTES de cualquier `refine`
 * custom — nunca se infiere del contenido (inferencia = superficie de
 * corrupción: un CSV es texto plano, todo llega como string). */
export type ColumnDataType = "string" | "number" | "integer" | "boolean" | "date" | "email" | "enum";

export interface ImportColumnDef<TRow> {
  /** Nombre de columna esperado en el header del CSV. Comparación
   * case-insensitive y con espacios circundantes recortados (ver
   * `row-validator.ts`) — pero SIEMPRE por nombre, nunca por índice
   * posicional: el orden de columnas de un archivo subido por un usuario
   * no es de confianza. */
  header: string;
  /** Campo destino en el objeto validado (`TRow`). */
  field: keyof TRow & string;
  type: ColumnDataType;
  /** Default `false`. Una columna ausente o vacía en una fila `required`
   * produce un `RowError` (`MISSING_REQUIRED_FIELD`) para ESA fila — nunca
   * aborta el archivo completo (ver README, punto 2). */
  required?: boolean;
  /** Solo relevante para `type: "enum"`: valores permitidos, comparación
   * exacta (case-sensitive) a propósito — un enum es casi siempre un
   * código de negocio (ej. un estado), no texto libre de usuario. */
  enumValues?: readonly string[];
  /** Si `true` (default `false`), una celda vacía se normaliza a `null` en
   * vez de evaluarse como ausente/inválida. No tiene efecto si `required`
   * es `true` y la columna además falta por completo (eso siempre es
   * error, sea `nullable` o no). */
  nullable?: boolean;
  /** Refinamiento adicional, compuesto DESPUÉS de la coerción de tipo base.
   * Nunca reemplaza la validación de tipo, solo la restringe más (ej. "el
   * SKU debe matchear `^[A-Z]{2}-\d{4}$`"). Debe ser puro y no lanzar. */
  refine?: (value: unknown) => { ok: true; value: unknown } | { ok: false; message: string };
}

export interface ImportTemplate<TRow> {
  /** Identificador estable de la plantilla (ej. "contactos.alta_masiva").
   * Se usa en metadata de auditoría, nunca en el nombre de archivo. */
  id: string;
  columns: ImportColumnDef<TRow>[];
  /** Campo(s) de negocio usados para detectar filas duplicadas DENTRO del
   * mismo archivo antes de escribir nada (ver README, punto 8). No implica
   * upsert automático contra la base — eso lo decide el `BatchWriter`
   * inyectado por el caller. */
  conflictKeys?: readonly (keyof TRow & string)[];
}

// ---------------------------------------------------------------------------
// Import — resultados y reporte de errores
// ---------------------------------------------------------------------------

export type RowErrorCode =
  | "MISSING_REQUIRED_FIELD"
  | "TYPE_MISMATCH"
  | "INVALID_ENUM_VALUE"
  | "REFINE_FAILED"
  | "DUPLICATE_IN_FILE"
  | "WRITE_FAILED";

export interface RowError {
  /** 1-indexed y relativo a las filas de DATOS (fila 1 = primera fila
   * después del header) — nunca al índice interno del parser ni al número
   * de línea de bytes, para que coincida con lo que el usuario ve al abrir
   * el CSV en una hoja de cálculo. */
  row: number;
  /** `field` del `ImportColumnDef` afectado. Ausente para errores que no
   * son atribuibles a una columna puntual (ej. `WRITE_FAILED` de un batch). */
  field?: string;
  code: RowErrorCode;
  message: string;
}

export interface ParsedRow<TRow> {
  row: number;
  data: TRow;
}

export interface ImportReport {
  totalRows: number;
  validRows: number;
  errorRows: number;
  errors: RowError[];
  /** `false` en `validate()` (dry-run, nunca escribe). `true` solo si
   * `commit()` corrió y efectivamente invocó al `BatchWriter` — ver README
   * §"Flujo obligatorio de dos fases". */
  committed: boolean;
  /** Presentes solo si `committed` es `true`. */
  insertedCount?: number;
  updatedCount?: number;
  skippedCount?: number;
  /** Hash (ej. SHA-256) del contenido del archivo fuente, calculado una
   * sola vez antes de parsear. Se usa para trazabilidad en auditoría
   * (§"Auditoría") — nunca para autorizar ni para deduplicar reintentos
   * automáticamente. */
  sourceFileHash?: string;
}

export interface ImportOptions {
  /** Default: ver `core/limits.ts` (`DEFAULT_MAX_FILE_BYTES`). */
  maxFileBytes?: number;
  /** Default: ver `core/limits.ts` (`DEFAULT_MAX_ROWS`). */
  maxRows?: number;
  /** Default `","`. Ver README sobre por qué no se autodetecta. */
  delimiter?: string;
  /** Detiene el import completo (sin escribir ningún batch adicional, pero
   * conservando lo ya escrito por batches previos) si la proporción de
   * filas con error supera este umbral (0-1). Default: ver
   * `core/limits.ts` (`DEFAULT_MAX_ERROR_RATE`). Defensa contra un archivo
   * completamente mal formado que "pasa" fila por fila igual (ej. el
   * usuario subió el archivo equivocado). */
  maxErrorRate?: number;
  /** Cantidad de filas válidas por llamada al `BatchWriter`. Default: ver
   * `core/limits.ts` (`DEFAULT_BATCH_SIZE`). */
  batchSize?: number;
  /** Si `true` (default), columnas del CSV no declaradas en el template se
   * ignoran silenciosamente. Si `false`, su sola presencia en el header es
   * un error DE ARCHIVO (no de fila) que corta antes de procesar ninguna
   * fila — útil cuando una columna inesperada es señal de "archivo
   * equivocado" más que de "columna extra inofensiva". */
  allowUnknownColumns?: boolean;
}

export interface BatchWriteResult {
  insertedCount: number;
  updatedCount: number;
  skippedCount: number;
  /** Errores de ESCRITURA (ej. violación de constraint de base de datos no
   * detectable en validación de fila), nunca de validación. Se funden en
   * `ImportReport.errors` con `code: "WRITE_FAILED"`. */
  errors: RowError[];
}

/**
 * Costura inyectable: la ÚNICA forma en que este paquete toca una base de
 * datos, y nunca directamente — siempre a través de esta función provista
 * por la app consumidora. Recibe objetos ya tipados y validados (nunca
 * strings crudos del CSV); delega la escritura real (típicamente un
 * `upsert()` de `@supabase/supabase-js`, que parametriza sus valores
 * internamente) a quien la implementa. Ver README §"Validaciones
 * anti-inyección y anti-corrupción", punto 5 — este paquete jamás concatena
 * valores del archivo en una sentencia SQL.
 */
export type BatchWriter<TRow> = (rows: readonly ParsedRow<TRow>[]) => Promise<BatchWriteResult>;

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

export type ExportColumnFormat = "string" | "number" | "integer" | "boolean" | "date" | "datetime";

export interface ExportColumnDef<TRow> {
  /** Identificador estable de columna, usado en `ExportOptions.columns` —
   * nunca el `header` (texto de UI, puede cambiar de idioma sin romper
   * nada), mismo criterio que `ColumnDef.key` en `@modulos/reports-export`. */
  key: string;
  header: string;
  accessor: (row: TRow) => unknown;
  format?: ExportColumnFormat;
}

export interface ExportTemplate<TRow> {
  id: string;
  columns: ExportColumnDef<TRow>[];
}

export interface ExportOptions {
  /** Subconjunto y orden de columnas a incluir, por `key`. Default: todas
   * las de la plantilla, en su orden declarado. */
  columns?: string[];
  delimiter?: string;
  /** Antepone BOM UTF-8. Default `true` — ver README (mismo supuesto que
   * `@modulos/reports-export`: Excel en Windows con acentos/"ñ" reales). */
  includeBom?: boolean;
  /** Límite duro de filas exportadas en un solo request. Default: ver
   * `core/limits.ts`. Defensa contra generar un archivo irrazonablemente
   * grande de una sola vez — no es una decisión de autorización. */
  maxRows?: number;
}

export interface ExportResult {
  content: string;
  filename: string;
  mimeType: string;
  rowCount: number;
}
