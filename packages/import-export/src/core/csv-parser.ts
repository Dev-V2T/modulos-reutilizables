import { ImportExportError } from "../errors.js";

export interface ParsedCsvRow {
  /** 1-indexed, relativo a las filas de DATOS (no cuenta el header). */
  row: number;
  raw: Record<string, string | undefined>;
}

export interface ParsedCsv {
  header: string[];
  rows: ParsedCsvRow[];
}

/**
 * Tokenizador RFC 4180 mínimo: reconoce campos entrecomillados (con comas,
 * saltos de línea y comillas escapadas `""` embebidas dentro de las
 * comillas) en vez de un `text.split(delimiter)` ingenuo. Un split naive
 * es la forma más común de corromper un CSV real: cualquier valor con una
 * coma dentro (ej. "Pérez, Juan" en una sola columna "nombre completo")
 * desplaza todas las columnas siguientes de esa fila. Ver README
 * §"Validaciones anti-inyección y anti-corrupción", punto 4.
 *
 * Limitación conocida de este esqueleto (documentada, no oculta): opera
 * sobre el string completo ya decodificado en memoria, no sobre un stream
 * de bytes — el límite de tamaño de archivo (`maxFileBytes`, ver
 * `core/limits.ts`) es, por ahora, la única defensa de memoria para
 * archivos grandes. Una implementación de streaming real (parsear a
 * medida que llegan los bytes, sin materializar el archivo completo) queda
 * como trabajo futuro fuera del alcance de este diseño inicial.
 */
function tokenizeCsv(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let i = 0;
  const len = text.length;

  while (i < len) {
    // `charAt` (a diferencia de `text[i]`) siempre devuelve `string`, nunca
    // `string | undefined` — evita casts/non-null-assertions innecesarios
    // bajo `noUncheckedIndexedAccess` en todo este tokenizador.
    const char = text.charAt(i);

    if (inQuotes) {
      if (char === '"') {
        if (text.charAt(i + 1) === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      field += char;
      i++;
      continue;
    }

    if (char === '"') {
      inQuotes = true;
      i++;
      continue;
    }
    if (char === delimiter) {
      row.push(field);
      field = "";
      i++;
      continue;
    }
    if (char === "\r") {
      if (text.charAt(i + 1) === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      i++;
      continue;
    }
    if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      i++;
      continue;
    }

    field += char;
    i++;
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  // Descarta filas de una sola celda vacía: típicamente la línea en blanco
  // final que queda si el archivo termina con un salto de línea.
  return rows.filter((r) => !(r.length === 1 && r[0] === ""));
}

/**
 * Parsea el contenido CSV completo (ya decodificado y validado como UTF-8
 * por `stripBomAndValidateUtf8`) en `header` + filas de datos mapeadas por
 * nombre de columna. Si una fila tiene menos celdas que el header, las
 * columnas faltantes quedan `undefined` (y `row-validator` las marcará
 * `MISSING_REQUIRED_FIELD` si esa columna es requerida) — no es un error
 * de archivo completo, es responsabilidad de la validación por fila.
 */
export function parseCsv(text: string, delimiter = ","): ParsedCsv {
  const rawRows = tokenizeCsv(text, delimiter);
  if (rawRows.length === 0) {
    throw new ImportExportError("EMPTY_FILE", "El archivo no contiene ninguna fila.");
  }

  const headerRow = rawRows[0];
  if (!headerRow) {
    throw new ImportExportError("EMPTY_FILE", "El archivo no contiene ninguna fila.");
  }
  const header = headerRow.map((h) => h.trim());
  const dataRows = rawRows.slice(1);

  const rows: ParsedCsvRow[] = dataRows.map((cells, idx) => {
    const raw: Record<string, string | undefined> = {};
    header.forEach((headerName, colIdx) => {
      raw[headerName] = cells[colIdx];
    });
    return { row: idx + 1, raw };
  });

  return { header, rows };
}
