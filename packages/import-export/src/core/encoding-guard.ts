import { ImportExportError } from "../errors.js";

const UTF8_BOM = new Uint8Array([0xef, 0xbb, 0xbf]);

function startsWithBom(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === UTF8_BOM[0] && bytes[1] === UTF8_BOM[1] && bytes[2] === UTF8_BOM[2];
}

/** Cantidad de bytes de control "sospechosos" (fuera de tab/LF/CR) a
 * inspeccionar en la MUESTRA inicial antes de decidir siquiera decodificar
 * el archivo completo — barato y suficiente para descartar binarios
 * disfrazados de ".csv" (ver README, punto 4) sin necesidad de un parser
 * completo. */
const SAMPLE_BYTES = 4096;
const MAX_CONTROL_BYTE_RATIO = 0.01;

/**
 * Heurística de "esto no es texto": un CSV real, sea cual sea su
 * contenido, es texto — no debería tener una proporción relevante de bytes
 * de control fuera de tab (0x09), LF (0x0a) y CR (0x0d). Un archivo binario
 * (ej. un .xlsx/.zip/.pdf renombrado a ".csv", o un binario arbitrario) sí
 * la tiene. No reemplaza la validación de encoding real (ver
 * `stripBomAndValidateUtf8`), es un descarte rápido previo.
 */
function hasSuspiciousBinaryContent(bytes: Uint8Array): boolean {
  const sampleLength = Math.min(bytes.length, SAMPLE_BYTES);
  if (sampleLength === 0) return false;

  let controlBytes = 0;
  for (let i = 0; i < sampleLength; i++) {
    const byte = bytes[i];
    if (byte === undefined) continue;
    const isPrintableOrWhitespace = byte === 0x09 || byte === 0x0a || byte === 0x0d || byte >= 0x20;
    if (!isPrintableOrWhitespace) {
      controlBytes++;
    }
  }

  return controlBytes / sampleLength > MAX_CONTROL_BYTE_RATIO;
}

/**
 * Valida y decodifica el contenido crudo de un archivo de import:
 *
 * 1. Descarta binarios disfrazados de CSV vía heurística de bytes de
 *    control (rápido, antes de intentar decodificar nada).
 * 2. Exige UTF-8 válido — `TextDecoder` en modo `fatal: true` en vez de
 *    intentar adivinar/transcodificar desde otro encoding. Adivinar mal un
 *    encoding es exactamente el tipo de "corrupción silenciosa" (texto que
 *    decodifica sin lanzar error pero con los caracteres equivocados) que
 *    este paquete busca evitar por diseño — ver README, punto 4.
 * 3. Remueve el BOM UTF-8 si está presente (Excel en Windows lo agrega al
 *    exportar), para que no termine como parte del valor de la primera
 *    columna del header.
 *
 * Lanza `ImportExportError` (`INVALID_ENCODING` o `MALFORMED_CSV`) — nunca
 * intenta "arreglar" el archivo ni continuar con datos parcialmente
 * corruptos.
 */
export function stripBomAndValidateUtf8(bytes: Uint8Array): string {
  if (bytes.length === 0) {
    throw new ImportExportError("EMPTY_FILE", "El archivo está vacío.");
  }

  if (hasSuspiciousBinaryContent(bytes)) {
    throw new ImportExportError(
      "MALFORMED_CSV",
      "El archivo no parece ser texto CSV (contiene una proporción alta de bytes no imprimibles)."
    );
  }

  const withoutBom = startsWithBom(bytes) ? bytes.subarray(3) : bytes;

  const decoder = new TextDecoder("utf-8", { fatal: true });
  try {
    return decoder.decode(withoutBom);
  } catch {
    throw new ImportExportError(
      "INVALID_ENCODING",
      "El archivo no es UTF-8 válido. Volvé a guardarlo con codificación UTF-8 y probá de nuevo."
    );
  }
}
