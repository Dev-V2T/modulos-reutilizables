import { describe, it, expect } from "vitest";
import { AppError, mapPostgresError } from "../../src/actions/errors.js";

describe("mapPostgresError", () => {
  it("devuelve el mismo AppError si ya lo es (no re-envuelve)", () => {
    const original = new AppError("FORBIDDEN");
    expect(mapPostgresError(original)).toBe(original);
  });

  it("mapea violación de unicidad (23505) a CONFLICT", () => {
    const pgError = { code: "23505", message: "duplicate key value violates unique constraint" };
    expect(mapPostgresError(pgError).code).toBe("CONFLICT");
  });

  it("mapea violación de FK (23503) a VALIDATION_ERROR", () => {
    const pgError = { code: "23503", message: "foreign key violation" };
    expect(mapPostgresError(pgError).code).toBe("VALIDATION_ERROR");
  });

  it("mapea violación de check (23514) a VALIDATION_ERROR", () => {
    const pgError = { code: "23514", message: "check constraint violated" };
    expect(mapPostgresError(pgError).code).toBe("VALIDATION_ERROR");
  });

  it("mapea insufficient_privilege (42501) a FORBIDDEN", () => {
    const pgError = { code: "42501", message: "insufficient privilege" };
    expect(mapPostgresError(pgError).code).toBe("FORBIDDEN");
  });

  it("mapea un código de Postgres no contemplado a INTERNAL_ERROR", () => {
    const pgError = { code: "99999", message: "algo raro" };
    expect(mapPostgresError(pgError).code).toBe("INTERNAL_ERROR");
  });

  it("mapea cualquier otro error desconocido a INTERNAL_ERROR sin filtrar detalles internos", () => {
    const weirdError = new Error("conexión rechazada por el host interno 10.0.0.5");
    const mapped = mapPostgresError(weirdError);
    expect(mapped.code).toBe("INTERNAL_ERROR");
    expect(mapped.message).not.toContain("10.0.0.5");
  });

  it("AppError usa el mensaje por defecto de ERROR_MESSAGES si no se pasa uno explícito", () => {
    const e = new AppError("NOT_FOUND");
    expect(e.message.length).toBeGreaterThan(0);
    expect(e.code).toBe("NOT_FOUND");
  });
});
