import { describe, expect, it } from "vitest";
import { parseCsv } from "../../src/core/csv-parser.js";
import { ImportExportError } from "../../src/errors.js";

describe("parseCsv()", () => {
  it("parsea header + filas simples", () => {
    const { header, rows } = parseCsv("nombre,email\nAna,ana@test.com\nLuis,luis@test.com");
    expect(header).toEqual(["nombre", "email"]);
    expect(rows).toEqual([
      { row: 1, raw: { nombre: "Ana", email: "ana@test.com" } },
      { row: 2, raw: { nombre: "Luis", email: "luis@test.com" } },
    ]);
  });

  it("respeta un campo entrecomillado con una coma embebida (RFC 4180) en vez de partirlo", () => {
    const { rows } = parseCsv('nombre,ciudad\n"Pérez, Juan",Córdoba');
    expect(rows[0]?.raw).toEqual({ nombre: "Pérez, Juan", ciudad: "Córdoba" });
  });

  it("respeta un campo entrecomillado con un salto de línea embebido", () => {
    const { rows } = parseCsv('nombre,notas\nAna,"línea 1\nlínea 2"');
    expect(rows[0]?.raw.notas).toBe("línea 1\nlínea 2");
  });

  it("interpreta comillas dobles escapadas (\"\") dentro de un campo entrecomillado", () => {
    const { rows } = parseCsv('nombre,apodo\nAna,"la ""jefa"""');
    expect(rows[0]?.raw.apodo).toBe('la "jefa"');
  });

  it("soporta delimitador ; configurable", () => {
    const { header, rows } = parseCsv("nombre;email\nAna;ana@test.com", ";");
    expect(header).toEqual(["nombre", "email"]);
    expect(rows[0]?.raw).toEqual({ nombre: "Ana", email: "ana@test.com" });
  });

  it("ignora la línea en blanco final si el archivo termina con salto de línea", () => {
    const { rows } = parseCsv("nombre\nAna\n");
    expect(rows).toHaveLength(1);
  });

  it("lanza EMPTY_FILE si no hay ninguna fila", () => {
    expect(() => parseCsv("")).toThrow(ImportExportError);
  });
});
