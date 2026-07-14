import { describe, expect, it } from "vitest";
import { computeDocumentExpirationStatus } from "../../src/core/expiration.js";

describe("computeDocumentExpirationStatus", () => {
  it("devuelve no_expiration si expiresAt es null o undefined", () => {
    const now = new Date("2026-07-14T00:00:00.000Z");
    expect(computeDocumentExpirationStatus(null, now)).toBe("no_expiration");
    expect(computeDocumentExpirationStatus(undefined, now)).toBe("no_expiration");
  });

  it("devuelve expired si expiresAt ya pasó", () => {
    const now = new Date("2026-07-14T00:00:00.000Z");
    expect(computeDocumentExpirationStatus("2026-07-01T00:00:00.000Z", now)).toBe("expired");
  });

  it("devuelve expiring_soon dentro de la ventana", () => {
    const now = new Date("2026-07-14T00:00:00.000Z");
    expect(computeDocumentExpirationStatus("2026-07-20T00:00:00.000Z", now, 30)).toBe(
      "expiring_soon"
    );
  });

  it("devuelve active fuera de la ventana", () => {
    const now = new Date("2026-07-14T00:00:00.000Z");
    expect(computeDocumentExpirationStatus("2027-01-01T00:00:00.000Z", now, 30)).toBe("active");
  });
});
