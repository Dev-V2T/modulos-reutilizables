import type { ImportColumnDef, RowError } from "../types.js";

/** Solo ISO 8601 (`YYYY-MM-DD`, con u sin hora/offset). Deliberadamente NO
 * se acepta `dd/mm/yyyy` ni `mm/dd/yyyy`: es una ambigüedad clásica entre
 * configuraciones regionales (el mismo string representa dos fechas
 * distintas según quién lo generó/lee) — exactamente el tipo de
 * "corrupción silenciosa" que este paquete busca evitar por diseño. Ver
 * README §"Validaciones anti-inyección y anti-corrupción", punto 4. */
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/;

/** Chequeo de FORMA, no de deliverability real (validar que un email
 * exista/reciba correo requiere confirmación por link, fuera del alcance
 * de un validador de fila síncrono). Una regex RFC 5322 completa es
 * notoriamente compleja y propensa a falsos negativos/positivos; esta es
 * deliberadamente simple — suficiente para atrapar valores claramente
 * corruptos ("no tiene @", "no tiene dominio"), no para reemplazar
 * verificación de email real. */
const BASIC_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type CoerceResult = { ok: true; value: unknown } | { ok: false; message: string };

/**
 * Coerciona un valor crudo (siempre `string`, porque todo lo que sale de
 * un CSV es texto plano) al tipo declarado en `column.type`. Nunca lanza:
 * un valor que no coerciona es un `RowError` de esa fila/columna, no una
 * excepción que interrumpa el archivo completo.
 */
function coerceValue(rawValue: string, column: Pick<ImportColumnDef<unknown>, "header" | "type" | "enumValues">): CoerceResult {
  switch (column.type) {
    case "string":
      return { ok: true, value: rawValue };

    case "number": {
      const num = Number(rawValue);
      if (!Number.isFinite(num)) {
        return { ok: false, message: `"${column.header}" debe ser un número (recibido: "${rawValue}").` };
      }
      return { ok: true, value: num };
    }

    case "integer": {
      const num = Number(rawValue);
      if (!Number.isInteger(num)) {
        return { ok: false, message: `"${column.header}" debe ser un número entero (recibido: "${rawValue}").` };
      }
      return { ok: true, value: num };
    }

    case "boolean": {
      const normalized = rawValue.trim().toLowerCase();
      if (["true", "1", "si", "sí", "yes"].includes(normalized)) return { ok: true, value: true };
      if (["false", "0", "no"].includes(normalized)) return { ok: true, value: false };
      return {
        ok: false,
        message: `"${column.header}" debe ser un valor booleano (true/false, si/no; recibido: "${rawValue}").`,
      };
    }

    case "date": {
      if (!ISO_DATE_RE.test(rawValue.trim())) {
        return {
          ok: false,
          message: `"${column.header}" debe ser una fecha en formato ISO 8601 (YYYY-MM-DD; recibido: "${rawValue}").`,
        };
      }
      const date = new Date(rawValue.trim());
      if (Number.isNaN(date.getTime())) {
        return { ok: false, message: `"${column.header}" no es una fecha válida (recibido: "${rawValue}").` };
      }
      return { ok: true, value: date };
    }

    case "email": {
      if (!BASIC_EMAIL_RE.test(rawValue.trim())) {
        return { ok: false, message: `"${column.header}" debe ser un email válido (recibido: "${rawValue}").` };
      }
      return { ok: true, value: rawValue.trim().toLowerCase() };
    }

    case "enum": {
      if (!column.enumValues || !column.enumValues.includes(rawValue)) {
        const allowed = column.enumValues?.join(", ") ?? "(sin valores declarados)";
        return { ok: false, message: `"${column.header}" debe ser uno de: ${allowed} (recibido: "${rawValue}").` };
      }
      return { ok: true, value: rawValue };
    }

    default: {
      const _exhaustive: never = column.type;
      return _exhaustive;
    }
  }
}

export type RowValidationResult<TRow> = { ok: true; data: TRow } | { ok: false; errors: RowError[] };

/**
 * Valida y coerciona UNA fila cruda (`header de columna -> valor string`)
 * contra las columnas de un `ImportTemplate`. Reglas, en orden:
 *
 * 1. Se recorta whitespace circundante de cada valor.
 * 2. Un valor vacío en columna `required` (y no `nullable`) es
 *    `MISSING_REQUIRED_FIELD`. Un valor vacío en columna no requerida (o
 *    `nullable`) se resuelve a `undefined`/`null` sin error.
 * 3. Coerción de tipo base (`coerceValue`) — nunca infiere el tipo del
 *    contenido, siempre usa `column.type` declarado.
 * 4. `column.refine`, si existe, corre DESPUÉS de la coerción de tipo
 *    exitosa, nunca antes ni en su reemplazo.
 *
 * Nunca lanza. Acumula TODOS los errores de la fila en vez de cortar en el
 * primero, para que el reporte final le muestre al usuario todo lo que
 * está mal en esa fila de una sola vez (mejor UX de corrección que un
 * error por vez).
 */
export function validateRow<TRow>(
  raw: Readonly<Record<string, string | undefined>>,
  columns: readonly ImportColumnDef<TRow>[],
  rowIndex: number
): RowValidationResult<TRow> {
  const errors: RowError[] = [];
  const data: Record<string, unknown> = {};

  for (const column of columns) {
    const rawValue = (raw[column.header] ?? "").trim();
    const isEmpty = rawValue.length === 0;

    if (isEmpty) {
      if (column.required && !column.nullable) {
        errors.push({
          row: rowIndex,
          field: column.field,
          code: "MISSING_REQUIRED_FIELD",
          message: `"${column.header}" es obligatorio.`,
        });
        continue;
      }
      data[column.field] = column.nullable ? null : undefined;
      continue;
    }

    const coerced = coerceValue(rawValue, column);
    if (!coerced.ok) {
      // "enum" tiene su propio código (`INVALID_ENUM_VALUE`) separado del
      // resto de tipos (`TYPE_MISMATCH`): de cara a la UI de corrección, un
      // valor que no matchea un tipo (ej. texto donde se esperaba número)
      // y un valor que no está en una lista cerrada de códigos de negocio
      // son dos clases de error distinguibles y accionables de forma
      // distinta (el segundo casi siempre sugiere mostrar la lista de
      // valores permitidos).
      const code = column.type === "enum" ? "INVALID_ENUM_VALUE" : "TYPE_MISMATCH";
      errors.push({ row: rowIndex, field: column.field, code, message: coerced.message });
      continue;
    }

    if (column.refine) {
      const refined = column.refine(coerced.value);
      if (!refined.ok) {
        errors.push({ row: rowIndex, field: column.field, code: "REFINE_FAILED", message: refined.message });
        continue;
      }
      data[column.field] = refined.value;
      continue;
    }

    data[column.field] = coerced.value;
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, data: data as TRow };
}
