import { describe, expect, it } from "vitest";
import { isDuplicateOfCurrent } from "../../src/versioning/version-service.js";

describe("isDuplicateOfCurrent", () => {
  it("devuelve false si no hay versión actual", () => {
    expect(isDuplicateOfCurrent("abc123", undefined)).toBe(false);
  });

  it("devuelve true si el checksum coincide con la versión actual", () => {
    expect(isDuplicateOfCurrent("abc123", { checksumSha256: "abc123" })).toBe(true);
  });

  it("devuelve false si el checksum difiere", () => {
    expect(isDuplicateOfCurrent("abc123", { checksumSha256: "xyz789" })).toBe(false);
  });
});
