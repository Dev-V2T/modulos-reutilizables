import { describe, expect, it } from "vitest";
import { selectColumns } from "../../src/columns/select-columns.js";
import { ReportExportError } from "../../src/errors.js";
import type { ColumnDef } from "../../src/types.js";

interface Row {
  id: string;
  total: number;
  activo: boolean;
}

const columns: ColumnDef<Row>[] = [
  { key: "id", header: "ID", accessor: (r) => r.id },
  { key: "total", header: "Total", accessor: (r) => r.total, format: "currency" },
  { key: "activo", header: "Activo", accessor: (r) => r.activo, format: "boolean" },
];

describe("selectColumns()", () => {
  it("devuelve todas las columnas en orden declarado si no se pide un subconjunto", () => {
    expect(selectColumns(columns)).toEqual(columns);
    expect(selectColumns(columns, [])).toEqual(columns);
  });

  it("respeta el orden pedido, no el orden de declaración", () => {
    const result = selectColumns(columns, ["total", "id"]);
    expect(result.map((c) => c.key)).toEqual(["total", "id"]);
  });

  it("ignora duplicados en la lista pedida sin duplicar la columna", () => {
    const result = selectColumns(columns, ["id", "id", "total"]);
    expect(result.map((c) => c.key)).toEqual(["id", "total"]);
  });

  it("lanza UNKNOWN_COLUMN si se pide una key inexistente", () => {
    expect(() => selectColumns(columns, ["id", "no-existe"])).toThrow(ReportExportError);
    try {
      selectColumns(columns, ["no-existe"]);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ReportExportError);
      expect((e as ReportExportError).code).toBe("UNKNOWN_COLUMN");
    }
  });

  it("lanza EMPTY_COLUMNS si la definición no tiene columnas", () => {
    expect(() => selectColumns([])).toThrow(ReportExportError);
    try {
      selectColumns([]);
      expect.unreachable();
    } catch (e) {
      expect((e as ReportExportError).code).toBe("EMPTY_COLUMNS");
    }
  });
});
