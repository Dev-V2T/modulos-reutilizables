import { describe, expect, it } from "vitest";
import { buildPdfBuffer } from "../../src/pdf/pdf-table-writer.js";
import type { ColumnDef } from "../../src/types.js";

interface Row {
  id: string;
  total: number;
}

const columns: ColumnDef<Row>[] = [
  { key: "id", header: "ID", accessor: (r) => r.id },
  { key: "total", header: "Total", accessor: (r) => r.total, format: "currency" },
];

function countPageObjects(buffer: Buffer): number {
  // Los objetos de página (`/Type /Page`, sin la "s" de `/Pages`) quedan como
  // texto plano en la estructura del PDF (solo los content streams se
  // comprimen con FlateDecode) — contar sus ocurrencias es una forma barata
  // de verificar cuántas páginas tiene el documento sin sumar una
  // dependencia de parseo de PDF solo para tests.
  const text = buffer.toString("latin1");
  const matches = text.match(/\/Type\s*\/Page(?!s)/g);
  return matches ? matches.length : 0;
}

describe("buildPdfBuffer()", () => {
  it("produce un buffer con firma de archivo PDF válida", async () => {
    const buffer = await buildPdfBuffer(columns, [{ id: "1", total: 100 }], { title: "Reporte" });
    expect(buffer.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(buffer.toString("latin1")).toContain("%%EOF");
  });

  it("produce al menos una página con 0 filas (solo encabezado)", async () => {
    const buffer = await buildPdfBuffer(columns, [], { title: "Reporte vacío" });
    expect(countPageObjects(buffer)).toBeGreaterThanOrEqual(1);
  });

  it("agrega páginas adicionales cuando las filas exceden el alto disponible", async () => {
    const manyRows: Row[] = Array.from({ length: 200 }, (_, i) => ({ id: String(i), total: i }));
    const buffer = await buildPdfBuffer(columns, manyRows, { title: "Reporte grande" });
    expect(countPageObjects(buffer)).toBeGreaterThan(1);
  });

  it("no revienta con un valor de columna null/undefined (se muestra como celda vacía)", async () => {
    const withNulls: Array<{ id: string; total: number | null }> = [{ id: "1", total: null }];
    await expect(
      buildPdfBuffer(columns as unknown as ColumnDef<{ id: string; total: number | null }>[], withNulls)
    ).resolves.toBeInstanceOf(Buffer);
  });
});
