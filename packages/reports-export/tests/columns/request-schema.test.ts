import { describe, expect, it } from "vitest";
import { buildExportRequestSchema } from "../../src/columns/request-schema.js";

describe("buildExportRequestSchema()", () => {
  it("acepta un pedido válido con formato y subconjunto de columnas permitidas", () => {
    const schema = buildExportRequestSchema(["id", "total", "activo"]);
    const parsed = schema.safeParse({ format: "csv", columns: ["total", "id"] });
    expect(parsed.success).toBe(true);
  });

  it("acepta un pedido sin 'columns' (opcional)", () => {
    const schema = buildExportRequestSchema(["id"]);
    expect(schema.safeParse({ format: "pdf" }).success).toBe(true);
  });

  it("rechaza un formato no permitido", () => {
    const schema = buildExportRequestSchema(["id"], ["csv"]);
    const parsed = schema.safeParse({ format: "pdf" });
    expect(parsed.success).toBe(false);
  });

  it("rechaza una columna que no está en la whitelist", () => {
    const schema = buildExportRequestSchema(["id", "total"]);
    const parsed = schema.safeParse({ format: "csv", columns: ["id", "secreta"] });
    expect(parsed.success).toBe(false);
  });

  it("rechaza campos no declarados (.strict, anti mass-assignment)", () => {
    const schema = buildExportRequestSchema(["id"]);
    const parsed = schema.safeParse({ format: "csv", extra: true });
    expect(parsed.success).toBe(false);
  });

  it("rechaza un array de columnas vacío explícito", () => {
    const schema = buildExportRequestSchema(["id", "total"]);
    const parsed = schema.safeParse({ format: "csv", columns: [] });
    expect(parsed.success).toBe(false);
  });

  it("lanza en tiempo de construcción si allowedColumnKeys está vacío", () => {
    expect(() => buildExportRequestSchema([])).toThrow();
  });
});
