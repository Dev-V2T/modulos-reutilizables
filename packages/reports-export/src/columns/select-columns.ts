import type { ColumnDef } from "../types.js";
import { ReportExportError } from "../errors.js";

/**
 * Resuelve el subconjunto/orden de columnas a exportar a partir de una lista
 * de `key`s solicitada, contra la lista COMPLETA de columnas que el
 * desarrollador de la app consumidora declaró como parte de
 * `ReportDefinition`. Esta función es, deliberadamente, el único lugar del
 * paquete que valida "columnas pedidas" contra "columnas permitidas" — ver
 * README §"Decisiones y supuestos": es una whitelist estructural (evita
 * exportar una columna que no exista en la definición), NO una decisión de
 * autorización. La propia `ReportDefinition.columns` que se le pasa acá YA
 * debe ser, de entrada, solo lo que el subject autenticado puede ver — eso
 * lo decide la app consumidora (típicamente con `can()`/`authz` de
 * `@modulos/security-core`) antes de construir la `ReportDefinition`, nunca
 * este paquete.
 *
 * - `requestedKeys` vacío o `undefined` -> se exportan TODAS las columnas,
 *   en el orden declarado.
 * - Una `key` repetida se ignora silenciosamente en su segunda aparición (no
 *   duplica la columna en el reporte).
 * - Una `key` que no exista en `allColumns` lanza `UNKNOWN_COLUMN` — nunca
 *   se ignora en silencio, para que un typo o un intento de referenciar una
 *   columna inexistente sea visible como error, no como una columna faltante
 *   sin explicación.
 */
export function selectColumns<TRow>(allColumns: ColumnDef<TRow>[], requestedKeys?: string[]): ColumnDef<TRow>[] {
  if (allColumns.length === 0) {
    throw new ReportExportError("EMPTY_COLUMNS", "La definición del reporte no tiene columnas.");
  }

  if (!requestedKeys || requestedKeys.length === 0) {
    return allColumns;
  }

  const byKey = new Map(allColumns.map((c) => [c.key, c] as const));
  const seen = new Set<string>();
  const selected: ColumnDef<TRow>[] = [];

  for (const key of requestedKeys) {
    if (seen.has(key)) continue;
    seen.add(key);

    const column = byKey.get(key);
    if (!column) {
      throw new ReportExportError("UNKNOWN_COLUMN", `Columna desconocida: "${key}".`, { key });
    }
    selected.push(column);
  }

  if (selected.length === 0) {
    throw new ReportExportError("EMPTY_COLUMNS", "Debe seleccionarse al menos una columna.");
  }

  return selected;
}
