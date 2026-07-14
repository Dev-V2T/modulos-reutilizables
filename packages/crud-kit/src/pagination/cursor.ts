import { AppError } from "@modulos/security-core";
import type { CursorPage, SortPreset } from "../types.js";

type CursorValue = string | number | boolean | null;

/**
 * Codifica el par de valores del `cursorKey` de un preset en un cursor
 * opaco. Nunca contiene nombres de columna: solo los VALORES de la última
 * fila de la página anterior. Base64url para que viaje seguro en una URL
 * sin escaping adicional.
 */
export function encodeCursor(values: readonly [CursorValue, CursorValue]): string {
  return Buffer.from(JSON.stringify(values), "utf8").toString("base64url");
}

/**
 * Decodifica y valida un cursor recibido del cliente. Cualquier cursor
 * malformado (base64 inválido, JSON inválido, forma incorrecta, tipos no
 * soportados) se traduce a un `AppError("VALIDATION_ERROR")` — nunca una
 * excepción cruda ni un crash: `authedAction()` ya sabe mapear `AppError`
 * a `Result` (ver `mapPostgresError`), así que basta con lanzarlo acá.
 */
export function decodeCursor(cursor: string): readonly [CursorValue, CursorValue] {
  const invalid = () =>
    new AppError("VALIDATION_ERROR", "Cursor de paginación inválido.", {
      cursor: ["El cursor no tiene un formato válido para este recurso."],
    });

  let json: string;
  try {
    json = Buffer.from(cursor, "base64url").toString("utf8");
  } catch {
    throw invalid();
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw invalid();
  }

  if (!Array.isArray(parsed) || parsed.length !== 2) {
    throw invalid();
  }

  for (const value of parsed) {
    const isSupported =
      value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean";
    if (!isSupported) {
      throw invalid();
    }
  }

  return parsed as [CursorValue, CursorValue];
}

/**
 * Interfaz mínima que necesita `paginateKeyset` para ejecutar las 3 formas
 * de query que puede requerir una página keyset. Deliberadamente NO
 * conoce Supabase: `crud-resource.ts` es quien la implementa contra el
 * query builder real (con `.eq()/.gt()/.lt()/.order()/.limit()`, nunca
 * `.or()`/`.filter()` con string crudo). Esto permite testear la lógica de
 * paginación con un runner fake en memoria (ver tests/pagination).
 */
export interface KeysetRunner<TRow> {
  /** Primera página (sin cursor): `ORDER BY col1,col2 LIMIT n`. */
  queryFirst(limit: number): Promise<TRow[]>;
  /**
   * Filas "empatadas" en `col1 === val1`, después de `val2` en `col2`
   * (`.eq(col1,val1).gt/lt(col2,val2)`), ordenadas por `col2`.
   */
  queryTie(val1: CursorValue, val2: CursorValue, limit: number): Promise<TRow[]>;
  /** Filas estrictamente después de `val1` en `col1` (`.gt/lt(col1,val1)`), ordenadas por col1,col2. */
  queryRest(val1: CursorValue, limit: number): Promise<TRow[]>;
}

/**
 * Pagina por keyset (columna compuesta `cursorKey`) SIN usar `.or()` ni
 * ningún string de filtro crudo interpolado a mano — ver README §3.1. La
 * condición "col1 > val1 OR (col1 = val1 AND col2 > val2)" (o su espejo
 * para `desc`) se descompone en DOS queries encadenadas con
 * `.eq()/.gt()/.lt()` puros:
 *   1. `queryTie`: agota primero las filas empatadas en col1 (mismo orden
 *      relativo que ya traían en la página anterior).
 *   2. `queryRest`: si `queryTie` no alcanzó a llenar la página, completa
 *      con filas estrictamente posteriores en col1.
 * Se pide `limit + 1` en cada tramo para saber si hay más allá de esta
 * página (`hasMore`) sin un `COUNT(*)` separado.
 */
export async function paginateKeyset<TRow>(
  runner: KeysetRunner<TRow>,
  cursorValues: readonly [CursorValue, CursorValue] | undefined,
  limit: number,
  preset: SortPreset
): Promise<CursorPage<TRow>> {
  let rows: TRow[];

  if (!cursorValues) {
    rows = await runner.queryFirst(limit + 1);
  } else {
    const [val1, val2] = cursorValues;
    const tieRows = await runner.queryTie(val1, val2, limit + 1);
    if (tieRows.length >= limit + 1) {
      rows = tieRows;
    } else {
      const restRows = await runner.queryRest(val1, limit + 1 - tieRows.length);
      rows = [...tieRows, ...restRows];
    }
  }

  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const last = items[items.length - 1];

  const nextCursor =
    hasMore && last !== undefined
      ? encodeCursor([
          (last as Record<string, unknown>)[preset.column] as CursorValue,
          (last as Record<string, unknown>)[preset.cursorKey[1]] as CursorValue,
        ])
      : null;

  return { items, nextCursor, hasMore };
}
