import { describe, expect, it } from "vitest";
import { escapeFormulaPrefix, exportToCsv } from "../../src/core/csv-exporter.js";
import { ImportExportError } from "../../src/errors.js";
import type { ExportTemplate } from "../../src/types.js";

interface Row {
  nombre: string;
  total: number;
}

const template: ExportTemplate<Row> = {
  id: "contactos",
  columns: [
    { key: "nombre", header: "Nombre", accessor: (r) => r.nombre },
    { key: "total", header: "Total", accessor: (r) => r.total, format: "number" },
  ],
};

describe("escapeFormulaPrefix()", () => {
  it("antepone una comilla simple si el texto empieza con = + - @ tab o CR (OWASP CSV Injection)", () => {
    expect(escapeFormulaPrefix("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
    expect(escapeFormulaPrefix("+1234")).toBe("'+1234");
    expect(escapeFormulaPrefix("-1234")).toBe("'-1234");
    expect(escapeFormulaPrefix("@import")).toBe("'@import");
    expect(escapeFormulaPrefix("\tsomething")).toBe("'\tsomething");
  });

  it("no toca texto normal", () => {
    expect(escapeFormulaPrefix("Juan Pérez")).toBe("Juan Pérez");
    expect(escapeFormulaPrefix("100")).toBe("100");
  });
});

describe("exportToCsv()", () => {
  it("incluye BOM UTF-8 por defecto", () => {
    const result = exportToCsv(template, []);
    expect(result.content.charCodeAt(0)).toBe(0xfeff);
  });

  it("permite desactivar el BOM", () => {
    const result = exportToCsv(template, [], { includeBom: false });
    expect(result.content.charCodeAt(0)).not.toBe(0xfeff);
  });

  it("escapa una celda con valor que empieza con fórmula, aunque venga de datos reales", () => {
    const result = exportToCsv(template, [{ nombre: "=cmd|'/c calc'!A1", total: 1 }], { includeBom: false });
    const lines = result.content.split("\r\n");
    expect(lines[1]).toContain("'=cmd");
  });

  it("lanza UNKNOWN_EXPORT_COLUMN si se pide una columna inexistente", () => {
    expect(() => exportToCsv(template, [], { columns: ["no-existe"] })).toThrow(ImportExportError);
  });

  it("respeta el subconjunto y orden de columnas pedido", () => {
    const result = exportToCsv(template, [{ nombre: "Ana", total: 10 }], {
      columns: ["total", "nombre"],
      includeBom: false,
    });
    expect(result.content.split("\r\n")[0]).toBe("Total,Nombre");
  });
});
