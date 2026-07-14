import type { ExportFormat } from "../types.js";

/** Rango Unicode de marcas diacriticas combinantes (tildes, dieresis,
 * virgulillas) que quedan como caracteres separados tras `.normalize("NFD")`
 * -- ej. una "o" con tilde se descompone en "o" + U+0301. Se usa el escape
 * `\uXXXX` (no el caracter literal) para que el archivo fuente sea
 * inequivoco en cualquier editor/encoding. */
const COMBINING_DIACRITICS = /[\u0300-\u036f]/g;

/** Convierte un titulo arbitrario en un slug seguro para nombre de archivo:
 * minusculas, sin diacriticos ("Facturacion" -> "facturacion"), espacios y
 * caracteres no alfanumericos colapsados a un unico "-", sin "-" al
 * principio/final. Nunca devuelve string vacio (fallback `"reporte"`). */
export function slugify(input: string): string {
  const normalized = input
    .normalize("NFD")
    .replace(COMBINING_DIACRITICS, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return normalized.length > 0 ? normalized : "reporte";
}

/** Nombre de archivo deterministico: `<slug>-<timestamp-iso-sin-separadores-invalidos>.<ext>`. */
export function buildFilename(prefix: string, format: ExportFormat, generatedAt: Date): string {
  const timestamp = generatedAt.toISOString().replace(/[:.]/g, "-");
  return `${slugify(prefix)}-${timestamp}.${format}`;
}
