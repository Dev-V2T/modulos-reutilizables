import { describe, expect, it } from "vitest";
import { computeBackoffMs, isRetryableHttpStatus } from "../../src/webhooks-out/retry.js";

describe("webhooks-out/retry", () => {
  it("isRetryableHttpStatus clasifica 429/5xx como reintentable", () => {
    expect(isRetryableHttpStatus(429)).toBe(true);
    expect(isRetryableHttpStatus(500)).toBe(true);
    expect(isRetryableHttpStatus(503)).toBe(true);
    expect(isRetryableHttpStatus(400)).toBe(false);
    expect(isRetryableHttpStatus(401)).toBe(false);
    expect(isRetryableHttpStatus(404)).toBe(false);
  });

  it("computeBackoffMs nunca excede el cap configurado", () => {
    for (let attempt = 0; attempt < 10; attempt++) {
      const ms = computeBackoffMs(attempt, { baseMs: 1_000, maxMs: 30_000 });
      expect(ms).toBeGreaterThanOrEqual(0);
      expect(ms).toBeLessThanOrEqual(30_000);
    }
  });
});
