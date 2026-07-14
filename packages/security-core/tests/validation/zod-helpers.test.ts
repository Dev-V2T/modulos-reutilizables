import { describe, it, expect } from "vitest";
import { z } from "zod";
import { strictObject, uuidSchema, paginationSchema, safeParseToResult } from "../../src/validation/zod-helpers.js";

describe("zod-helpers", () => {
  it("strictObject rechaza propiedades no declaradas", () => {
    const schema = strictObject({ name: z.string() });
    expect(schema.safeParse({ name: "a", extra: 1 }).success).toBe(false);
  });

  it("strictObject acepta el shape exacto", () => {
    const schema = strictObject({ name: z.string() });
    expect(schema.safeParse({ name: "a" }).success).toBe(true);
  });

  it("uuidSchema valida un UUID y rechaza texto arbitrario", () => {
    expect(uuidSchema.safeParse("123e4567-e89b-12d3-a456-426614174000").success).toBe(true);
    expect(uuidSchema.safeParse("no-es-un-uuid").success).toBe(false);
  });

  it("paginationSchema aplica defaults", () => {
    const result = paginationSchema.parse({});
    expect(result).toEqual({ page: 1, pageSize: 20 });
  });

  it("paginationSchema coerciona strings numéricos", () => {
    const coerced = paginationSchema.parse({ page: "3", pageSize: "50" });
    expect(coerced).toEqual({ page: 3, pageSize: 50 });
  });

  it("paginationSchema rechaza pageSize fuera de rango", () => {
    expect(paginationSchema.safeParse({ pageSize: 500 }).success).toBe(false);
  });

  it("paginationSchema rechaza page menor a 1", () => {
    expect(paginationSchema.safeParse({ page: 0 }).success).toBe(false);
  });

  it("safeParseToResult devuelve ok() en éxito", () => {
    const schema = z.strictObject({ n: z.number() });
    const result = safeParseToResult(schema, { n: 5 });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.n).toBe(5);
  });

  it("safeParseToResult devuelve err(VALIDATION_ERROR) con fieldErrors en fallo", () => {
    const schema = z.strictObject({ n: z.number() });
    const result = safeParseToResult(schema, { n: "no-es-numero" });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("VALIDATION_ERROR");
      expect(result.error.fieldErrors?.n).toBeDefined();
    }
  });
});
