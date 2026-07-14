import { describe, expect, it } from "vitest";
import {
  normalizeCompany,
  normalizeEmail,
  normalizeName,
  normalizePhone,
  normalizeTaxId,
  toNormalizedContact,
} from "../../src/core/normalization.js";

describe("normalizeName", () => {
  it("quita acentos, pasa a minúsculas y colapsa espacios", () => {
    expect(normalizeName("  José   Pérez  ")).toBe("jose perez");
  });
});

describe("normalizeEmail", () => {
  it("recorta y pasa a minúsculas", () => {
    expect(normalizeEmail("  Persona@Ejemplo.COM ")).toBe("persona@ejemplo.com");
  });

  it("devuelve null si queda vacío", () => {
    expect(normalizeEmail("   ")).toBeNull();
  });
});

describe("normalizePhone", () => {
  it("deja solo dígitos", () => {
    expect(normalizePhone("(011) 4444-5555")).toBe("01144445555");
  });

  it("conserva el '+' inicial si venía en formato internacional", () => {
    expect(normalizePhone("+54 9 11 4444-5555")).toBe("+5491144445555");
  });

  it("devuelve null si no hay dígitos", () => {
    expect(normalizePhone("---")).toBeNull();
  });
});

describe("normalizeTaxId", () => {
  it("quita separadores y pasa a mayúsculas", () => {
    expect(normalizeTaxId("30-71234567-9")).toBe("3071234567");
    expect(normalizeTaxId("abc-123")).toBe("ABC123");
  });
});

describe("normalizeCompany", () => {
  it("aplica el mismo criterio que normalizeName", () => {
    expect(normalizeCompany("Ácme S.A.")).toBe("acme s.a.");
  });
});

describe("toNormalizedContact", () => {
  it("aplica normalización a cada campo y filtra emails/teléfonos vacíos", () => {
    const contact = {
      id: "c1",
      tenantId: "tenant-a",
      ownerUserId: "owner-1",
      fullName: "  Juan Pérez ",
      emails: ["Juan@Ejemplo.com", "   "],
      phones: ["011 4444-5555", "---"],
      taxId: "30-71234567-9",
      company: "Acme S.A.",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };

    const normalized = toNormalizedContact(contact);

    expect(normalized.normalizedName).toBe("juan perez");
    expect(normalized.normalizedEmails).toEqual(["juan@ejemplo.com"]);
    expect(normalized.normalizedPhones).toEqual(["01144445555"]);
    expect(normalized.normalizedTaxId).toBe("3071234567");
    expect(normalized.normalizedCompany).toBe("acme s.a.");
    expect(normalized.tenantId).toBe("tenant-a");
    expect(normalized.source).toBe(contact);
  });
});
