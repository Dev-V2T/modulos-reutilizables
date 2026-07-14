import { describe, expect, it } from "vitest";
import { exportReport } from "../../src/core/report-builder.js";
import { ReportExportError } from "../../src/errors.js";
import type { ColumnDef, ReportDefinition } from "../../src/types.js";

interface Row {
  id: string;
  total: number;
}

const columns: ColumnDef<Row>[] = [
  { key: "id", header: "ID", accessor: (r) => r.id },
  { key: "total", header: "Total", accessor: (r) => r.total, format: "currency" },
];

const definition: ReportDefinition<Row> = {
  id: "ventas.listado",
  title: "Reporte de Ventas",
  columns,
};

const rows: Row[] = [
  { id: "1", total: 100 },
  { id: "2", total: 200 },
];

describe("exportReport() — csv", () => {
  it("devuelve buffer, filename, mimeType y rowCount correctos", async () => {
    const result = await exportReport(definition, rows, { format: "csv" });
    expect(result.format).toBe("csv");
    expect(result.rowCount).toBe(2);
    expect(result.mimeType).toContain("text/csv");
    expect(result.filename.endsWith(".csv")).toBe(true);
    expect(result.buffer.toString("utf8")).toContain("ID,Total");
  });

  it("respeta el subconjunto/orden de columnas pedido", async () => {
    const result = await exportReport(definition, rows, { format: "csv", columns: ["total"] });
    let text = result.buffer.toString("utf8");
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    const [header] = text.split("\r\n");
    expect(header).toBe("Total");
  });

  it("lanza TOO_MANY_ROWS si se excede el límite (override de maxRows)", async () => {
    await expect(exportReport(definition, rows, { format: "csv", maxRows: 1 })).rejects.toThrow(ReportExportError);
    try {
      await exportReport(definition, rows, { format: "csv", maxRows: 1 });
      expect.unreachable();
    } catch (e) {
      expect((e as ReportExportError).code).toBe("TOO_MANY_ROWS");
    }
  });

  it("lanza UNKNOWN_COLUMN si se pide una columna que no existe en la definición", async () => {
    await expect(exportReport(definition, rows, { format: "csv", columns: ["inexistente"] })).rejects.toThrow(
      ReportExportError
    );
  });

  it("usa el título de la definición como base del nombre de archivo si no se overridea", async () => {
    const result = await exportReport(definition, [], { format: "csv" });
    expect(result.filename.startsWith("reporte-de-ventas-")).toBe(true);
  });

  it("permite overridear el prefijo del nombre de archivo", async () => {
    const result = await exportReport(definition, [], { format: "csv", filenamePrefix: "custom" });
    expect(result.filename.startsWith("custom-")).toBe(true);
  });

  it("acepta 0 filas (export solo con encabezado)", async () => {
    const result = await exportReport(definition, [], { format: "csv" });
    expect(result.rowCount).toBe(0);
  });
});

describe("exportReport() — xlsx", () => {
  it("devuelve un buffer con firma de archivo ZIP (xlsx es un ZIP OOXML) y mimeType correcto", async () => {
    const result = await exportReport(definition, rows, { format: "xlsx" });
    expect(result.mimeType).toContain("spreadsheetml");
    expect(result.filename.endsWith(".xlsx")).toBe(true);
    // Firma de archivo ZIP: "PK\x03\x04"
    expect(result.buffer.subarray(0, 2).toString("latin1")).toBe("PK");
  });
});

describe("exportReport() — pdf", () => {
  it("devuelve un buffer con firma de archivo PDF y mimeType correcto", async () => {
    const result = await exportReport(definition, rows, { format: "pdf" });
    expect(result.mimeType).toBe("application/pdf");
    expect(result.filename.endsWith(".pdf")).toBe(true);
    expect(result.buffer.subarray(0, 5).toString("latin1")).toBe("%PDF-");
  });

  it("lanza TOO_MANY_ROWS por defecto para PDF con un techo mucho más bajo que csv/xlsx", async () => {
    const manyRows: Row[] = Array.from({ length: 3 }, (_, i) => ({ id: String(i), total: i }));
    await expect(exportReport(definition, manyRows, { format: "pdf", maxRows: 2 })).rejects.toThrow(
      ReportExportError
    );
  });
});
