import { describe, expect, it } from "vitest";
import { createSlidingWindowRateLimiter } from "../../src/rate-limit/sliding-window.js";
import { createInMemoryRateLimiterStore } from "../../src/rate-limit/memory-store.js";

describe("rate-limit/sliding-window", () => {
  it("permite requests por debajo del límite", async () => {
    const limiter = createSlidingWindowRateLimiter(createInMemoryRateLimiterStore());
    const windowStart = 60_000; // alineado a un múltiplo de windowMs
    const d1 = await limiter("key-a", 5, 60_000, windowStart);
    const d2 = await limiter("key-a", 5, 60_000, windowStart + 1_000);
    expect(d1.allowed).toBe(true);
    expect(d2.allowed).toBe(true);
  });

  it("deniega una vez superado el límite dentro de la misma ventana", async () => {
    const limiter = createSlidingWindowRateLimiter(createInMemoryRateLimiterStore());
    const windowStart = 60_000;
    let last;
    for (let i = 0; i < 6; i++) {
      last = await limiter("key-b", 5, 60_000, windowStart + i);
    }
    expect(last!.allowed).toBe(false);
  });

  it("pondera la ventana anterior al entrar a una ventana nueva (sliding, no fixed-window)", async () => {
    const store = createInMemoryRateLimiterStore();
    const limiter = createSlidingWindowRateLimiter(store);
    const windowMs = 60_000;
    const firstWindowStart = 0;

    // Agota el límite en la ventana anterior.
    for (let i = 0; i < 5; i++) {
      await limiter("key-c", 5, windowMs, firstWindowStart + 1_000);
    }

    // Justo al entrar a la ventana siguiente, casi toda la ventana anterior
    // todavía "pesa" -> debería denegar pese a que el contador crudo de la
    // ventana actual es 1 (a diferencia de un fixed-window que permitiría
    // una ráfaga completa nueva acá).
    const nextWindowStart = windowMs;
    const decision = await limiter("key-c", 5, windowMs, nextWindowStart + 1);
    expect(decision.allowed).toBe(false);
  });
});
