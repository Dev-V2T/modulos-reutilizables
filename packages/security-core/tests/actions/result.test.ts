import { describe, it, expect } from "vitest";
import { ok, err, isOk } from "../../src/actions/result.js";

describe("Result<T>", () => {
  it("ok() produce un resultado exitoso", () => {
    const r = ok({ id: 1 });
    expect(r.ok).toBe(true);
    expect(isOk(r)).toBe(true);
    if (isOk(r)) {
      expect(r.data.id).toBe(1);
    }
  });

  it("err() produce un resultado fallido con code y message", () => {
    const r = err("VALIDATION_ERROR", "inválido", { field: ["requerido"] });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe("VALIDATION_ERROR");
      expect(r.error.fieldErrors?.field).toEqual(["requerido"]);
    }
  });

  it("isOk() actúa como type guard para filtrar resultados exitosos", () => {
    const results = [ok(1), err("NOT_FOUND", "no encontrado"), ok(2)];
    const oks = results.filter(isOk);
    expect(oks).toHaveLength(2);
    expect(oks.map((r) => r.data)).toEqual([1, 2]);
  });
});
