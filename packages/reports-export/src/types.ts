/**
 * Contrato público de `reports-export`. Deliberadamente NO conoce Supabase,
 * RLS, ni ningún modelo de autorización: `rows` (el array de datos) llega ya
 * filtrado/autorizado por quien llama — este paquete asume esa garantía y
 * nunca la verifica. Ver README §"Decisiones y supuestos", punto 1.
 */

/** Formato de presentación de una columna. Determina tanto el texto mostrado
 * (CSV/PDF) como el tipo nativo + `numFmt` escrito en Excel (ver
 * `formatters/index.ts`). */
export type ColumnFormat =
  | "string"
  | "number"
  | "integer"
  | "currency"
  | "percent"
  | "date"
  | "datetime"
  | "boolean";

export type ColumnAlign = "left" | "center" | "right";

export interface ColumnDef<TRow> {
  /** Identificador estable de la columna (ej. "invoice.total"). Es la ÚNICA
   * forma en que un caller externo (ej. el input de una Server Action) puede
   * referirse a una columna — nunca su índice ni su `header` (que es texto
   * de UI, puede cambiar de idioma/redacción sin romper nada). */
  key: string;
  /** Etiqueta mostrada en la fila de encabezado. */
  header: string;
  /** Extractor puro: `(row) => valor`. Nunca debe lanzar por una fila
   * individual "rara" — devolver `null`/`undefined` en ese caso, que los
   * formatters ya tratan como celda vacía. */
  accessor: (row: TRow) => unknown;
  /** Default: `"string"`. */
  format?: ColumnFormat;
  /** Default: `"right"` para columnas numéricas/fecha, `"left"` para el resto
   * (ver `defaultAlignForFormat` en `formatters/index.ts`). */
  align?: ColumnAlign;
  /** Ancho relativo (peso), usado por Excel (columnas) y PDF (reparto de
   * ancho de tabla). No es un ancho absoluto: dos columnas con `width: 2` y
   * `width: 1` respectivamente ocupan el doble de espacio una de la otra.
   * Si se omite, se asume peso `1` (reparto equitativo). */
  width?: number;
  /** Código ISO 4217 para columnas `"currency"`. Default: `"ARS"` (ver
   * README, supuesto de mercado/locale por defecto del monorepo). */
  currency?: string;
  /** Override de locale por columna. Si se omite, se usa el locale del
   * reporte/opciones de exportación. */
  locale?: string;
}

export type ExportFormat = "csv" | "xlsx" | "pdf";

export interface ReportDefinition<TRow> {
  /** Identificador estable del reporte (ej. "facturas.listado"). Se usa en
   * metadata de auditoría (`security/audit-metadata.ts`) — nunca en el
   * nombre de archivo visible al usuario final. */
  id: string;
  /** Título mostrado en el PDF y usado como base del nombre de archivo. */
  title: string;
  columns: ColumnDef<TRow>[];
  /** Locale BCP 47 por defecto para formatear fechas/números/moneda de este
   * reporte. Default: `"es-AR"` (ver README §"Decisiones y supuestos"). */
  locale?: string;
}

export interface ExportOptions {
  format: ExportFormat;
  /** Subconjunto y orden de columnas a incluir, por `key`. Si se omite, se
   * exportan TODAS las columnas de la definición en su orden declarado. */
  columns?: string[];
  /** Override del locale del reporte para esta exportación puntual. */
  locale?: string;
  /** Override del límite de filas por formato (ver `core/limits.ts`). Pensado
   * para bajar el límite, no para subirlo sin criterio — es una defensa
   * contra generar documentos irrazonablemente grandes en un solo request,
   * no una decisión de autorización. */
  maxRows?: number;
  /** Texto libre embebido en el pie del PDF y en los metadatos del workbook
   * de Excel (ej. email o nombre del usuario que generó el export). Nunca se
   * usa para autorizar nada. */
  generatedBy?: string;
  /** Momento de generación. Default: `new Date()`. Se recibe como parámetro
   * (en vez de llamar a `new Date()` internamente sin forma de override)
   * para que los tests puedan fijarlo. */
  generatedAt?: Date;
  /** Prefijo del nombre de archivo antes de sluggificar. Default:
   * `definition.title`. */
  filenamePrefix?: string;
}

export interface ExportResult {
  buffer: Buffer;
  filename: string;
  mimeType: string;
  rowCount: number;
  format: ExportFormat;
}
