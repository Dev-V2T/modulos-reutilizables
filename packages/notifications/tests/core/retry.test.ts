import { describe, expect, it, vi } from "vitest";
import { computeBackoffMs, withRetry } from "../../src/core/retry.js";
import { NotificationSendError } from "../../src/adapters/types.js";

describe("computeBackoffMs()", () => {
  it("crece exponencialmente sin jitter", () => {
    const opts = { jitter: false, baseDelayMs: 100, maxDelayMs: 10_000 };
    expect(computeBackoffMs(1, opts)).toBe(100);
    expect(computeBackoffMs(2, opts)).toBe(200);
    expect(computeBackoffMs(3, opts)).toBe(400);
    expect(computeBackoffMs(4, opts)).toBe(800);
  });

  it("respeta el techo maxDelayMs", () => {
    const opts = { jitter: false, baseDelayMs: 1000, maxDelayMs: 3000 };
    expect(computeBackoffMs(10, opts)).toBe(3000);
  });

  it("con jitter, el resultado es determinístico dado un random() inyectado", () => {
    const opts = { jitter: true, baseDelayMs: 100, maxDelayMs: 10_000 };
    // random() fijo en 0.5 -> la mitad del techo exponencial de ese intento.
    expect(computeBackoffMs(1, opts, () => 0.5)).toBe(50);
    expect(computeBackoffMs(2, opts, () => 0.5)).toBe(100);
  });

  it("con jitter, nunca excede el techo exponencial de ese intento", () => {
    const opts = { jitter: true, baseDelayMs: 100, maxDelayMs: 10_000 };
    expect(computeBackoffMs(3, opts, () => 0.999999)).toBeLessThanOrEqual(400);
    expect(computeBackoffMs(3, opts, () => 0)).toBe(0);
  });
});

describe("withRetry()", () => {
  it("no reintenta si la primera llamada tiene éxito", async () => {
    const fn = vi.fn(async () => "ok");
    const result = await withRetry(fn, () => true, { maxAttempts: 3 }, { delay: async () => {} });
    expect(result).toBe("ok");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("reintenta hasta agotar maxAttempts si el error es retryable", async () => {
    const error = new NotificationSendError("falla transitoria", { retryable: true, channel: "email" });
    const fn = vi.fn(async () => {
      throw error;
    });

    await expect(
      withRetry(fn, (e) => e instanceof NotificationSendError && e.retryable, { maxAttempts: 3 }, { delay: async () => {} })
    ).rejects.toThrow(error);

    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("no reintenta si isRetryable() devuelve false, y relanza el error original", async () => {
    const error = new NotificationSendError("error de validación, no reintentar", {
      retryable: false,
      channel: "email",
    });
    const fn = vi.fn(async () => {
      throw error;
    });

    await expect(
      withRetry(fn, (e) => e instanceof NotificationSendError && e.retryable, { maxAttempts: 5 }, { delay: async () => {} })
    ).rejects.toBe(error);

    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("se recupera si un intento intermedio falla pero uno posterior tiene éxito", async () => {
    const error = new NotificationSendError("falla transitoria", { retryable: true, channel: "sms" });
    let intentos = 0;
    const fn = vi.fn(async () => {
      intentos += 1;
      if (intentos < 3) throw error;
      return "recuperado";
    });

    const result = await withRetry(fn, () => true, { maxAttempts: 5 }, { delay: async () => {} });
    expect(result).toBe("recuperado");
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("espera con el delay inyectado entre reintentos", async () => {
    const delays: number[] = [];
    const error = new NotificationSendError("falla", { retryable: true, channel: "email" });
    const fn = vi.fn(async () => {
      throw error;
    });

    await expect(
      withRetry(
        fn,
        () => true,
        { maxAttempts: 3, jitter: false, baseDelayMs: 10, maxDelayMs: 1000 },
        { delay: async (ms) => { delays.push(ms); } }
      )
    ).rejects.toThrow();

    expect(delays).toEqual([10, 20]);
  });
});
