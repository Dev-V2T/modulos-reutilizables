import { describe, expect, it } from "vitest";
import {
  buildFullApiKey,
  generateApiKeySecret,
  hashApiKeySecret,
  verifyApiKeySecret,
  visiblePrefix,
} from "../../src/api-keys/hashing.js";
import { generateApiKey } from "../../src/api-keys/generate.js";

describe("api-keys/hashing", () => {
  it("genera secretos con suficiente entropía y sin colisiones triviales", () => {
    const a = generateApiKeySecret();
    const b = generateApiKeySecret();
    expect(a).not.toEqual(b);
    expect(a.length).toBeGreaterThan(30);
  });

  it("construye la key completa con el prefijo de entorno", () => {
    const fullKey = buildFullApiKey("live", "abc123");
    expect(fullKey).toBe("smx_live_abc123");
  });

  it("hashea de forma determinística y verifica correctamente", () => {
    const fullKey = buildFullApiKey("test", generateApiKeySecret());
    const hash = hashApiKeySecret(fullKey);
    expect(hashApiKeySecret(fullKey)).toBe(hash);
    expect(verifyApiKeySecret(fullKey, hash)).toBe(true);
    expect(verifyApiKeySecret(fullKey + "x", hash)).toBe(false);
  });

  it("visiblePrefix nunca expone el secreto completo", () => {
    const fullKey = buildFullApiKey("live", generateApiKeySecret());
    const prefix = visiblePrefix(fullKey);
    expect(prefix.length).toBeLessThan(fullKey.length);
    expect(fullKey.startsWith(prefix)).toBe(true);
  });
});

describe("api-keys/generate", () => {
  it("rechaza generar una key sin scopes", () => {
    expect(() =>
      generateApiKey({ tenantId: "t1", name: "sin scopes", scopes: [], createdBy: "u1" })
    ).toThrow(/al menos un scope/);
  });

  it("emite una key con record y plaintextKey consistentes", () => {
    const issued = generateApiKey({
      tenantId: "t1",
      name: "integración erp",
      scopes: ["contacts:read"],
      createdBy: "u1",
    });

    expect(issued.record.scopes).toEqual(["contacts:read"]);
    expect(issued.record.status).toBe("active");
    expect(issued.record.keyHash).toBe(hashApiKeySecret(issued.plaintextKey));
    expect(issued.record.keyPrefix).toBe(visiblePrefix(issued.plaintextKey));
    // El record nunca debe tener el secreto en texto plano.
    expect(JSON.stringify(issued.record)).not.toContain(issued.plaintextKey);
  });
});
