import { describe, expect, it } from "vitest";
import { maskEmail, maskPhone, maskIdentifier } from "../../src/audit/masking.js";

describe("maskEmail()", () => {
  it("conserva la primera letra del local-part y el dominio completo", () => {
    expect(maskEmail("jane.doe@example.com")).toBe("j***@example.com");
  });

  it("devuelve '***' para un string sin '@'", () => {
    expect(maskEmail("no-es-un-email")).toBe("***");
  });
});

describe("maskPhone()", () => {
  it("deja solo los últimos 2 dígitos visibles", () => {
    expect(maskPhone("+54 9 11 2345-6789")).toBe("***89");
  });

  it("devuelve '**' si hay 2 dígitos o menos", () => {
    expect(maskPhone("5")).toBe("**");
  });
});

describe("maskIdentifier()", () => {
  it("trunca a los primeros N caracteres con un indicador de truncado", () => {
    expect(maskIdentifier("00000000-0000-0000-0000-000000000001")).toBe("00000000…");
  });

  it("devuelve el id sin cambios si ya es más corto que visibleChars", () => {
    expect(maskIdentifier("abc", 8)).toBe("abc");
  });
});
