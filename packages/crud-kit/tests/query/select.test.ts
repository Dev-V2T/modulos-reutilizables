import { describe, expect, it } from "vitest";
import { buildSelect } from "../../src/query/select.js";

describe("buildSelect()", () => {
  it("arma el string de select a partir de columnas explícitas", () => {
    expect(buildSelect(["id", "nombre", "created_at"])).toBe("id,nombre,created_at");
  });

  it("rechaza un dto vacío", () => {
    expect(() => buildSelect([])).toThrow(/no puede estar vacío/);
  });

  it('rechaza "*" en cualquier posición', () => {
    expect(() => buildSelect(["id", "*"])).toThrow(/no puede incluir "\*"/);
  });

  it("rechaza columnas vacías o no-string", () => {
    expect(() => buildSelect(["id", ""])).toThrow(/columna inválida/);
  });

  it("rechaza columnas duplicadas", () => {
    expect(() => buildSelect(["id", "nombre", "id"])).toThrow(/duplicada/);
  });
});
