import { describe, expect, it } from "vitest";
import { buildCsv, escapeFormulaPrefix } from "../../src/csv/csv-writer.js";
import type { ColumnDef } from "../../src/types.js";

interface Row {
  nombre: string;
  total: number;
  notas: string;
}

const columns: ColumnDef<Row>[] = [
  { key: "nombre", header: "Nombre", accessor: (r) => r.nombre },
  { key: "total", header: "Total", accessor: (r) => r.total, format: "currency" },
  { key: "notas", header: "Notas", accessor: (r) => r.notas },
];

describe("escapeFormulaPrefix()", () => {
  it("antepone una comilla simple si el texto empieza con = + - @ tab o CR", () => {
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

describe("buildCsv()", () => {
  it("incluye BOM UTF-8 por defecto", () => {
    const csv = buildCsv(columns, []);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
  });

  it("permite desactivar el BOM", () => {
    const csv = buildCsv(columns, [], { includeBom: false });
    expect(csv.charCodeAt(0)).not.toBe(0xfeff);
  });

  it("genera encabezado + filas separadas por CRLF por defecto", () => {
    const csv = buildCsv(columns, [{ nombre: "Ana", total: 100, notas: "ok" }], { includeBom: false });
    const lines = csv.split("\r\n");
    expect(lines[0]).toBe("Nombre,Total,Notas");
    expect(lines[1]).toContain("Ana");
  });

  it("neutraliza una celda cuyo valor formateado empieza con '='", () => {
    const csv = buildCsv(columns, [{ nombre: "=cmd|calc", total: 0, notas: "" }], { includeBom: false });
    const [, dataLine] = csv.split("\r\n");
    expect(dataLine).toContain("'=cmd|calc");
  });

  it("entrecomilla campos que contienen el delimitador, comillas o saltos de línea", () => {
    const csv = buildCsv(columns, [{ nombre: 'Juan, "Che" Pérez\nlínea2', total: 0, notas: "" }], {
      includeBom: false,
    });
    const [, dataLine] = csv.split("\r\n");
    expect(dataLine.startsWith('"Juan, ""Che"" Pérez')).toBe(true);
  });

  it("usa el delimitador configurado", () => {
    const csv = buildCsv(columns, [{ nombre: "Ana", total: 1, notas: "" }], {
      includeBom: false,
      delimiter: ";",
    });
    expect(csv.split("\r\n")[0]).toBe("Nombre;Total;Notas");
  });
});
