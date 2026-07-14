import { describe, expect, it, vi } from "vitest";
import { commitImport, validateImport } from "../../src/core/csv-importer.js";
import { ImportExportError } from "../../src/errors.js";
import type { ImportTemplate, ParsedRow } from "../../src/types.js";

interface Contact {
  nombre: string;
  email: string;
}

const template: ImportTemplate<Contact> = {
  id: "contactos.alta_masiva",
  columns: [
    { header: "Nombre", field: "nombre", type: "string", required: true },
    { header: "Email", field: "email", type: "email", required: true },
  ],
  conflictKeys: ["email"],
};

function toBytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

describe("validateImport()", () => {
  it("reporta filas válidas e inválidas sin escribir nada", () => {
    const csv = "Nombre,Email\nAna,ana@test.com\nSin Email,\nLuis,no-es-email";
    const result = validateImport(toBytes(csv), template);

    expect(result.committed).toBe(false);
    expect(result.totalRows).toBe(3);
    expect(result.validRows).toBe(1);
    expect(result.errorRows).toBe(2);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.data.nombre).toBe("Ana");
    expect(result.sourceFileHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("detecta filas duplicadas dentro del mismo archivo según conflictKeys", () => {
    const csv = "Nombre,Email\nAna,ana@test.com\nAna Duplicada,ana@test.com";
    const result = validateImport(toBytes(csv), template);

    expect(result.rows).toHaveLength(1);
    expect(result.errors.some((e) => e.code === "DUPLICATE_IN_FILE")).toBe(true);
  });

  it("lanza MISSING_REQUIRED_COLUMNS si al header le falta una columna requerida", () => {
    const csv = "Nombre\nAna";
    expect(() => validateImport(toBytes(csv), template)).toThrow(ImportExportError);
  });

  it("lanza UNKNOWN_COLUMNS si allowUnknownColumns es false y hay columnas no declaradas", () => {
    const csv = "Nombre,Email,Telefono\nAna,ana@test.com,123";
    expect(() => validateImport(toBytes(csv), template, { allowUnknownColumns: false })).toThrow(ImportExportError);
  });

  it("permite columnas desconocidas por defecto", () => {
    const csv = "Nombre,Email,Telefono\nAna,ana@test.com,123";
    const result = validateImport(toBytes(csv), template);
    expect(result.validRows).toBe(1);
  });

  it("lanza FILE_TOO_LARGE si el archivo excede maxFileBytes", () => {
    const csv = "Nombre,Email\nAna,ana@test.com";
    expect(() => validateImport(toBytes(csv), template, { maxFileBytes: 5 })).toThrow(ImportExportError);
  });
});

describe("commitImport()", () => {
  it("escribe solo las filas válidas, en lotes, vía el writer inyectado", async () => {
    const csv = "Nombre,Email\nAna,ana@test.com\nSin Email,";
    const writer = vi.fn(async (rows: readonly ParsedRow<Contact>[]) => ({
      insertedCount: rows.length,
      updatedCount: 0,
      skippedCount: 0,
      errors: [],
    }));

    const report = await commitImport(toBytes(csv), template, writer, { maxErrorRate: 1 });

    expect(report.committed).toBe(true);
    expect(writer).toHaveBeenCalledTimes(1);
    expect(writer.mock.calls[0]?.[0]).toHaveLength(1);
    expect(report.insertedCount).toBe(1);
  });

  it("nunca invoca al writer si la tasa de error supera maxErrorRate", async () => {
    const csv = "Nombre,Email\n,\n,\nAna,ana@test.com";
    const writer = vi.fn(async (_rows: readonly ParsedRow<Contact>[]) => ({
      insertedCount: 0,
      updatedCount: 0,
      skippedCount: 0,
      errors: [],
    }));

    await expect(commitImport(toBytes(csv), template, writer, { maxErrorRate: 0.5 })).rejects.toThrow(
      ImportExportError
    );
    expect(writer).not.toHaveBeenCalled();
  });

  it("acumula errores de escritura del writer sin abortar los batches restantes", async () => {
    const csv = "Nombre,Email\nAna,ana@test.com\nLuis,luis@test.com";
    const writer = vi.fn(async (rows: readonly ParsedRow<Contact>[]) => ({
      insertedCount: rows.length - 1,
      updatedCount: 0,
      skippedCount: 0,
      errors: [{ row: rows[0]?.row ?? 1, code: "WRITE_FAILED" as const, message: "constraint violada" }],
    }));

    const report = await commitImport(toBytes(csv), template, writer, { batchSize: 1, maxErrorRate: 1 });

    expect(writer).toHaveBeenCalledTimes(2);
    expect(report.errors.filter((e) => e.code === "WRITE_FAILED")).toHaveLength(2);
  });
});
