import type { ExportFormat } from "../types.js";

/**
 * Techo de filas por defecto por formato, pensado como defensa contra
 * denegación de servicio de UN request de exportación desmedido — nunca
 * como una decisión de autorización (ver `ReportExportError`). Los tres
 * formatos tienen costos muy distintos por fila:
 *
 * - `csv`: concatenación de strings, sin costo de layout. El techo es alto,
 *   pensado para no ser el cuello de botella real (lo sería el tamaño de
 *   memoria del array `rows` en sí, responsabilidad de quien arma esa
 *   fuente de datos).
 * - `xlsx`: `exceljs` construye el workbook en memoria antes de serializar;
 *   más caro que CSV por fila (estilos, tipos, fórmulas de referencia
 *   internas del formato OOXML) pero sigue siendo razonable a decenas de
 *   miles de filas.
 * - `pdf`: el más caro por lejos — cada fila es layout de texto + posible
 *   salto de página, en un documento pensado para LEERSE, no para procesar
 *   como datos. Un PDF de 100k filas es, en la práctica, inutilizable para
 *   un humano; el techo por defecto es deliberadamente bajo.
 *
 * Todos overrideables vía `ExportOptions.maxRows` (pensado para bajar el
 * límite en un endpoint puntual, no para subirlo sin criterio).
 */
export const DEFAULT_MAX_ROWS: Record<ExportFormat, number> = {
  csv: 200_000,
  xlsx: 100_000,
  pdf: 2_000,
};
