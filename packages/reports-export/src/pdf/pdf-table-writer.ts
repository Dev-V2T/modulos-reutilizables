import PDFDocument from "pdfkit";
import type { ColumnDef } from "../types.js";
import { defaultAlignForFormat, formatDisplayValue, type FormatOptions } from "../formatters/index.js";

export interface PdfOptions extends FormatOptions {
  title?: string;
  generatedBy?: string;
  generatedAt?: Date;
}

const PAGE_MARGIN = 36;
const ROW_HEIGHT = 16;
const HEADER_ROW_HEIGHT = 18;
const CELL_PADDING_X = 4;
const FONT_SIZE = 8;
const HEADER_FONT_SIZE = 8;
const STRIPE_COLOR = "#f2f2f2";
const HEADER_BG_COLOR = "#e3e3e3";
const TEXT_COLOR = "#111111";
const MUTED_COLOR = "#666666";

/**
 * Reparte el ancho disponible entre columnas según su `width` relativo
 * (default `1` si no se declara — ver `ColumnDef.width`). Nunca deja una
 * columna con ancho 0 aunque su peso relativo sea muy chico frente a otras.
 */
function computeColumnWidths<TRow>(columns: ColumnDef<TRow>[], usableWidth: number): number[] {
  const weights = columns.map((c) => (c.width && c.width > 0 ? c.width : 1));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  return weights.map((w) => (w / totalWeight) * usableWidth);
}

/**
 * Genera un PDF tabular con `pdfkit` en vez de `pdfmake` — ver README
 * §"Investigación previa y decisiones de diseño" para el contrapunto
 * completo: `pdfmake` tiene mejor soporte declarativo de tablas, pero su
 * `Printer` en Node exige mapear cada familia tipográfica a un archivo de
 * fuente real (no expone las 14 fuentes estándar de PDF sin configurar
 * rutas a `.ttf`/`.afm`), lo que obligaría a este paquete a empaquetar
 * binarios de fuentes o a que la app consumidora los provea. `pdfkit` trae
 * las 14 fuentes estándar (Helvetica, Times, Courier) sin ningún asset
 * externo, así que se implementa acá un layout de tabla compacto y propio
 * (encabezado repetido por página, alternancia de color de fila, números de
 * página) sobre su API imperativa.
 */
export async function buildPdfBuffer<TRow>(
  columns: ColumnDef<TRow>[],
  rows: readonly TRow[],
  options: PdfOptions = {}
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const layout = columns.length > 6 ? "landscape" : "portrait";
    const doc = new PDFDocument({ size: "A4", layout, margin: PAGE_MARGIN, bufferPages: true });

    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", (err: Error) => reject(err));

    const usableWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const startX = doc.page.margins.left;
    const widths = computeColumnWidths(columns, usableWidth);

    doc.fontSize(16).fillColor(TEXT_COLOR).text(options.title ?? "Reporte", startX, doc.y);
    const generatedAt = options.generatedAt ?? new Date();
    const generatedAtText = new Intl.DateTimeFormat(options.locale ?? "es-AR", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(generatedAt);
    const subtitle = options.generatedBy ? `Generado el ${generatedAtText} · ${options.generatedBy}` : `Generado el ${generatedAtText}`;
    doc.fontSize(8).fillColor(MUTED_COLOR).text(subtitle, startX, doc.y + 2);
    doc.moveDown(1);

    function drawHeaderRow(y: number): number {
      doc.rect(startX, y, usableWidth, HEADER_ROW_HEIGHT).fill(HEADER_BG_COLOR);
      let x = startX;
      doc.font("Helvetica-Bold").fontSize(HEADER_FONT_SIZE).fillColor(TEXT_COLOR);
      columns.forEach((col, idx) => {
        const width = widths[idx] ?? 0;
        doc.text(col.header, x + CELL_PADDING_X, y + 4, {
          width: Math.max(width - CELL_PADDING_X * 2, 0),
          align: col.align ?? defaultAlignForFormat(col.format ?? "string"),
          lineBreak: false,
          ellipsis: true,
        });
        x += width;
      });
      doc.font("Helvetica");
      return y + HEADER_ROW_HEIGHT;
    }

    const bottomLimit = doc.page.height - doc.page.margins.bottom;
    let y = drawHeaderRow(doc.y);

    rows.forEach((row, rowIndex) => {
      if (y + ROW_HEIGHT > bottomLimit) {
        doc.addPage();
        y = drawHeaderRow(doc.page.margins.top);
      }

      if (rowIndex % 2 === 1) {
        doc.rect(startX, y, usableWidth, ROW_HEIGHT).fill(STRIPE_COLOR);
      }

      let x = startX;
      doc.fontSize(FONT_SIZE).fillColor(TEXT_COLOR);
      columns.forEach((col, idx) => {
        const width = widths[idx] ?? 0;
        const format = col.format ?? "string";
        const raw = col.accessor(row);
        const text = formatDisplayValue(raw, format, {
          locale: col.locale ?? options.locale,
          currency: col.currency ?? options.currency,
          booleanLabels: options.booleanLabels,
        });
        doc.text(text, x + CELL_PADDING_X, y + 4, {
          width: Math.max(width - CELL_PADDING_X * 2, 0),
          align: col.align ?? defaultAlignForFormat(format),
          lineBreak: false,
          ellipsis: true,
        });
        x += width;
      });

      y += ROW_HEIGHT;
    });

    const pageRange = doc.bufferedPageRange();
    for (let i = pageRange.start; i < pageRange.start + pageRange.count; i++) {
      doc.switchToPage(i);
      doc
        .fontSize(7)
        .fillColor(MUTED_COLOR)
        .text(`Página ${i - pageRange.start + 1} de ${pageRange.count}`, startX, doc.page.height - PAGE_MARGIN + 12, {
          width: usableWidth,
          align: "center",
        });
    }

    doc.end();
  });
}
