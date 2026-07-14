/**
 * Lógica pura, SÍ implementada completa (no es un stub) — mismo criterio que
 * `normalization.ts`. Implementa las dos métricas de similitud de string más
 * citadas en la bibliografía de record linkage/deduplicación consultada (ver
 * README §"Investigación previa", punto 1): distancia de Levenshtein y
 * similitud de Jaro-Winkler. `matching.ts` (stub) las usa como building
 * blocks para el score ponderado por campo.
 *
 * Nota de rendimiento: para datasets grandes, la fuente consultada recomienda
 * una librería en C++ (ej. RapidFuzz) en vez de esta implementación en JS
 * puro. Se deja esta implementación de referencia porque (a) es lo bastante
 * chica y correcta para el volumen de datos de una PyME/CRM mediano, y (b)
 * evita una dependencia nativa opcional en un paquete tier 3 — ver README,
 * decisión 6, sobre cuándo migrar a una librería dedicada.
 */

/** Distancia de edición (inserción/borrado/sustitución) entre dos strings. */
export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  let previousRow = Array.from({ length: b.length + 1 }, (_, i) => i);

  for (let i = 0; i < a.length; i++) {
    const currentRow = [i + 1];
    for (let j = 0; j < b.length; j++) {
      const insertCost = currentRow[j]! + 1;
      const deleteCost = previousRow[j + 1]! + 1;
      const substituteCost = previousRow[j]! + (a[i] === b[j] ? 0 : 1);
      currentRow.push(Math.min(insertCost, deleteCost, substituteCost));
    }
    previousRow = currentRow;
  }

  return previousRow[b.length]!;
}

/** Similitud normalizada en `[0, 1]` derivada de Levenshtein: `1` = idénticos,
 * `0` = completamente distintos (respecto al largo del más largo de los dos). */
export function levenshteinSimilarity(a: string, b: string): number {
  const maxLength = Math.max(a.length, b.length);
  if (maxLength === 0) return 1;
  return 1 - levenshteinDistance(a, b) / maxLength;
}

const JARO_WINKLER_PREFIX_SCALE = 0.1;
const JARO_WINKLER_MAX_PREFIX_LENGTH = 4;

/** Similitud de Jaro en `[0, 1]`. Base de Jaro-Winkler. */
export function jaroSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length === 0 || b.length === 0) return 0;

  const matchDistance = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const aMatches = new Array<boolean>(a.length).fill(false);
  const bMatches = new Array<boolean>(b.length).fill(false);

  let matches = 0;
  for (let i = 0; i < a.length; i++) {
    const start = Math.max(0, i - matchDistance);
    const end = Math.min(i + matchDistance + 1, b.length);
    for (let j = start; j < end; j++) {
      if (bMatches[j] || a[i] !== b[j]) continue;
      aMatches[i] = true;
      bMatches[j] = true;
      matches++;
      break;
    }
  }

  if (matches === 0) return 0;

  let transpositions = 0;
  let k = 0;
  for (let i = 0; i < a.length; i++) {
    if (!aMatches[i]) continue;
    while (!bMatches[k]) k++;
    if (a[i] !== b[k]) transpositions++;
    k++;
  }

  return (matches / a.length + matches / b.length + (matches - transpositions / 2) / matches) / 3;
}

/**
 * Similitud de Jaro-Winkler en `[0, 1]`: Jaro + un boost por prefijo común
 * (hasta 4 caracteres), pensada para nombres propios donde los primeros
 * caracteres suelen ser más estables que el resto (ej. errores de tipeo
 * hacia el final). Es la métrica que `matching.ts` usa por defecto para
 * `normalizedName`/`normalizedCompany`.
 */
export function jaroWinklerSimilarity(a: string, b: string): number {
  const jaro = jaroSimilarity(a, b);

  let prefixLength = 0;
  for (let i = 0; i < Math.min(a.length, b.length, JARO_WINKLER_MAX_PREFIX_LENGTH); i++) {
    if (a[i] !== b[i]) break;
    prefixLength++;
  }

  return jaro + prefixLength * JARO_WINKLER_PREFIX_SCALE * (1 - jaro);
}
