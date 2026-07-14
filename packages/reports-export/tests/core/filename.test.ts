import { describe, expect, it } from "vitest";
import { slugify, buildFilename } from "../../src/core/filename.js";

describe("slugify()", () => {
  it("minusculiza, quita diacríticos y colapsa separadores", () => {
    expect(slugify("Facturación Mensual 2026")).toBe("facturacion-mensual-2026");
  });

  it("quita caracteres no alfanuméricos como / y ñ los transforma en n", () => {
    expect(slugify("Ventas 2026/Q1 (Ñoño)")).toBe("ventas-2026-q1-nono");
  });

  it("nunca deja guiones al principio/final", () => {
    expect(slugify("  *** Reporte *** ")).toBe("reporte");
  });

  it("devuelve 'reporte' si el input queda vacío tras sluggificar", () => {
    expect(slugify("!!!")).toBe("reporte");
    expect(slugify("")).toBe("reporte");
  });
});

describe("buildFilename()", () => {
  it("combina slug + timestamp ISO sin ':' ni '.' + extensión del formato", () => {
    const date = new Date("2026-07-14T10:30:00.000Z");
    const name = buildFilename("Reporte de Ventas", "xlsx", date);
    expect(name.startsWith("reporte-de-ventas-2026-07-14T10-30-00-000Z")).toBe(true);
    expect(name.endsWith(".xlsx")).toBe(true);
    expect(name).not.toContain(":");
  });
});
