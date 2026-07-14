import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { buildExcelBuffer } from "../../src/excel/excel-writer.js";
import type { ColumnDef } from "../../src/types.js";

interface Row {
  nombre: string;
  total: number;
  activo: boolean;
  formulaSospechosa: string;
}

const columns: ColumnDef<Row>[] = [
  { key: "nombre", header: "Nombre", accessor: (r) => r.nombre },
  { key: "total", header: "Total", accessor: (r) => r.total, format: "currency" },
  { key: "activo", header: "Activo", accessor: (r) => r.activo, format: "boolean" },
  { key: "formulaSospechosa", header: "Nota", accessor: (r) => r.formulaSospechosa },
];

const rows: Row[] = [
  { nombre: "Ana", total: 1500, activo: true, formulaSospechosa: "=cmd|'/c calc'!A1" },
  { nombre: "Beto", total: 300.25, activo: false, formulaSospechosa: "normal" },
];

async function readBackWorkbook(buffer: Buffer) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  return workbook;
}

describe("buildExcelBuffer()", () => {
  it("produce un workbook legible con encabezado y valores esperados", async () => {
    const buffer = await buildExcelBuffer(columns, rows, { title: "Reporte de prueba" });
    const workbook = await readBackWorkbook(buffer);
    const sheet = workbook.worksheets[0];
    expect(sheet).toBeDefined();

    const headerRow = sheet!.getRow(1);
    expect(headerRow.getCell(1).value).toBe("Nombre");
    expect(headerRow.getCell(1).font?.bold).toBe(true);

    const dataRow = sheet!.getRow(2);
    expect(dataRow.getCell(1).value).toBe("Ana");
    expect(dataRow.getCell(2).value).toBe(1500);
  });

  it("neutraliza una celda de texto que empieza con '=' (formula injection guard)", async () => {
    const buffer = await buildExcelBuffer(columns, rows);
    const workbook = await readBackWorkbook(buffer);
    const sheet = workbook.worksheets[0]!;
    const cell = sheet.getRow(2).getCell(4);
    expect(String(cell.value)).toMatch(/^'=/);
  });

  it("congela la fila de encabezado", async () => {
    const buffer = await buildExcelBuffer(columns, rows);
    const workbook = await readBackWorkbook(buffer);
    const sheet = workbook.worksheets[0]!;
    expect(sheet.views?.[0]?.state).toBe("frozen");
  });

  it("sanitiza el nombre de hoja si el título tiene caracteres inválidos", async () => {
    const buffer = await buildExcelBuffer(columns, [], { title: "Ventas 2026/Q1: cierre" });
    const workbook = await readBackWorkbook(buffer);
    expect(workbook.worksheets[0]!.name).not.toContain("/");
    expect(workbook.worksheets[0]!.name).not.toContain(":");
  });

  it("aplica numFmt de moneda a la columna 'currency'", async () => {
    const buffer = await buildExcelBuffer(columns, rows);
    const workbook = await readBackWorkbook(buffer);
    const sheet = workbook.worksheets[0]!;
    const cell = sheet.getRow(2).getCell(2);
    expect(cell.numFmt).toBeDefined();
  });
});
