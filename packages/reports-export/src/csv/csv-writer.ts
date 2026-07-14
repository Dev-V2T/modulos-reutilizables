import type { ColumnDef } from "../types.js";
import { formatDisplayValue, type FormatOptions } from "../formatters/index.js";

export interface CsvOptions extends FormatOptions {
  delimiter?: string;
  /** Antepone el BOM UTF-8 (`﻿`). Default `true`: Excel en Windows (el
   * consumidor más común de un ".csv" en un mercado hispanohablante, con
   * acentos/"ñ" en casi cualquier dato real) no detecta UTF-8 sin BOM y
   * muestra caracteres corruptos ("mojibake"). Ver README §"Decisiones y
   * supuestos". */
  includeBom?: boolean;
  lineEnding?: "\n" | "\r\n";
}

const DEFAULT_OPTIONS: Required<Pick<CsvOptions, "delimiter" | "includeBom" | "lineEnding">> = {
  delimiter: ",",
  includeBom: true,
  lineEnding: "\r\n",
};

/**
 * Neutraliza inyección de fórmulas ("CSV/formula injection", OWASP): si el
 * texto empieza con un carácter que Excel/LibreOffice/Google Sheets
 * interpreta como inicio de fórmula (`= + - @`, o un tab/CR que puede
 * desplazar el parseo), se antepone una comilla simple. Esto vuelve el
 * contenido literal en cualquier hoja de cálculo que lo abra, a costa de un
 * carácter visible de más en ese caso (aceptado como trade-off de
 * seguridad). Se aplica SIEMPRE, sin importar si el valor "parece" venir de
 * un usuario o no — el paquete no tiene forma de saber, desde acá, cuál
 * columna es de confianza y cuál no.
 */
export function escapeFormulaPrefix(text: string): string {
  if (/^[=+\-@\t\r]/.test(text)) {
    return `'${text}`;
  }
  return text;
}

function quoteCsvField(raw: string, delimiter: string): string {
  const needsQuoting = raw.includes(delimiter) || raw.includes('"') || raw.includes("\n") || raw.includes("\r");
  const escaped = raw.replace(/"/g, '""');
  return needsQuoting ? `"${escaped}"` : escaped;
}

/**
 * Construye el contenido CSV completo (encabezado + filas) como string.
 * Pura: no toca el filesystem ni conoce Buffer/Response — eso es
 * responsabilidad de quien la invoque (`core/report-builder.ts`).
 */
export function buildCsv<TRow>(columns: ColumnDef<TRow>[], rows: readonly TRow[], options: CsvOptions = {}): string {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const lines: string[] = [];

  const headerLine = columns
    .map((c) => quoteCsvField(escapeFormulaPrefix(c.header), opts.delimiter))
    .join(opts.delimiter);
  lines.push(headerLine);

  for (const row of rows) {
    const cells = columns.map((col) => {
      const raw = col.accessor(row);
      const text = formatDisplayValue(raw, col.format ?? "string", {
        locale: col.locale ?? opts.locale,
        currency: col.currency ?? opts.currency,
        booleanLabels: opts.booleanLabels,
      });
      return quoteCsvField(escapeFormulaPrefix(text), opts.delimiter);
    });
    lines.push(cells.join(opts.delimiter));
  }

  const body = lines.join(opts.lineEnding);
  return opts.includeBom ? `﻿${body}` : body;
}
