import type { ColumnAlign, ColumnFormat } from "../types.js";

export const DEFAULT_LOCALE = "es-AR";
export const DEFAULT_CURRENCY = "ARS";

export interface FormatOptions {
  locale?: string;
  currency?: string;
  /** Etiquetas para `format: "boolean"`. Default `{ true: "Sí", false: "No" }`
   * — ver README §"Decisiones y supuestos" (default en español, overrideable). */
  booleanLabels?: { true: string; false: string };
}

const DEFAULT_BOOLEAN_LABELS = { true: "Sí", false: "No" };

/** Alineación por defecto según el formato de columna, si `ColumnDef.align`
 * no se especifica: los formatos "de cifra" se alinean a la derecha (lectura
 * convencional de tablas numéricas), el resto a la izquierda. */
export function defaultAlignForFormat(format: ColumnFormat): ColumnAlign {
  switch (format) {
    case "number":
    case "integer":
    case "currency":
    case "percent":
      return "right";
    case "date":
    case "datetime":
    case "boolean":
    case "string":
      return "left";
    default: {
      const _exhaustive: never = format;
      return _exhaustive;
    }
  }
}

function toDate(value: unknown): Date | undefined {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : value;
  if (typeof value === "string" || typeof value === "number") {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? undefined : d;
  }
  return undefined;
}

function toFiniteNumber(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

/**
 * Formatea un valor crudo a texto para mostrar (CSV, PDF, y fallback de
 * Excel cuando el valor no pudo interpretarse como el tipo nativo esperado).
 * `null`/`undefined`/valores no interpretables en el formato pedido se
 * muestran como cadena vacía — nunca "null"/"undefined"/"NaN" en el
 * documento final.
 */
export function formatDisplayValue(value: unknown, format: ColumnFormat, opts: FormatOptions = {}): string {
  if (value === null || value === undefined) return "";
  const locale = opts.locale ?? DEFAULT_LOCALE;

  switch (format) {
    case "string":
      return String(value);

    case "number": {
      const n = toFiniteNumber(value);
      return n === undefined ? "" : new Intl.NumberFormat(locale).format(n);
    }

    case "integer": {
      const n = toFiniteNumber(value);
      return n === undefined ? "" : new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(n);
    }

    case "currency": {
      const n = toFiniteNumber(value);
      if (n === undefined) return "";
      return new Intl.NumberFormat(locale, {
        style: "currency",
        currency: opts.currency ?? DEFAULT_CURRENCY,
      }).format(n);
    }

    case "percent": {
      // Convención: el valor crudo es una fracción (0.25 -> "25%"), no un
      // entero ya multiplicado por 100. Ver README §"Decisiones y supuestos".
      const n = toFiniteNumber(value);
      return n === undefined
        ? ""
        : new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 2 }).format(n);
    }

    case "date": {
      const d = toDate(value);
      return d === undefined ? "" : new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(d);
    }

    case "datetime": {
      const d = toDate(value);
      return d === undefined
        ? ""
        : new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(d);
    }

    case "boolean": {
      const labels = opts.booleanLabels ?? DEFAULT_BOOLEAN_LABELS;
      if (typeof value === "boolean") return value ? labels.true : labels.false;
      if (typeof value === "string") {
        if (value === "true") return labels.true;
        if (value === "false") return labels.false;
      }
      return String(value);
    }

    default: {
      const _exhaustive: never = format;
      return _exhaustive;
    }
  }
}

/** Valor nativo + formato numérico Excel (`numFmt`) para un valor dado. Se
 * usa desde `excel/excel-writer.ts` para que las columnas numéricas/fecha
 * queden como celdas realmente numéricas/fecha en el `.xlsx` (ordenables,
 * sumables, filtrables), no como texto pre-formateado. Si el valor no puede
 * interpretarse en el tipo nativo esperado, cae a texto vía
 * `formatDisplayValue` (never revienta el export por una fila con datos
 * inconsistentes). */
export interface ExcelNativeValue {
  value: string | number | Date | boolean;
  numFmt?: string;
}

const EXCEL_NUM_FMT: Partial<Record<ColumnFormat, string>> = {
  number: "#,##0.00",
  integer: "#,##0",
  currency: '"$"#,##0.00',
  percent: "0.00%",
  date: "dd/mm/yyyy",
  datetime: "dd/mm/yyyy hh:mm",
};

export function toExcelNativeValue(value: unknown, format: ColumnFormat, opts: FormatOptions = {}): ExcelNativeValue {
  if (value === null || value === undefined) return { value: "" };

  switch (format) {
    case "number":
    case "integer":
    case "percent": {
      const n = toFiniteNumber(value);
      return n === undefined
        ? { value: formatDisplayValue(value, format, opts) }
        : { value: n, numFmt: EXCEL_NUM_FMT[format] };
    }

    case "currency": {
      const n = toFiniteNumber(value);
      return n === undefined ? { value: formatDisplayValue(value, format, opts) } : { value: n, numFmt: EXCEL_NUM_FMT.currency };
    }

    case "date":
    case "datetime": {
      const d = toDate(value);
      return d === undefined ? { value: formatDisplayValue(value, format, opts) } : { value: d, numFmt: EXCEL_NUM_FMT[format] };
    }

    case "boolean": {
      if (typeof value === "boolean") return { value };
      return { value: formatDisplayValue(value, format, opts) };
    }

    case "string":
      return { value: String(value) };

    default: {
      const _exhaustive: never = format;
      return _exhaustive;
    }
  }
}
