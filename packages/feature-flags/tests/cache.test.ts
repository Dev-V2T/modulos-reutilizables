import { describe, expect, it, vi } from "vitest";
import { createInMemoryFlagCache } from "../src/cache.js";
import type { FlagEvaluation } from "../src/types.js";

const key = { flagKey: "beta.dashboard_v2", tenantId: "tenant-1" };

function makeEvaluation(value: boolean): FlagEvaluation<boolean> {
  return { flagKey: key.flagKey, value, reason: "DEFAULT", evaluatedAt: new Date().toISOString() };
}

describe("createInMemoryFlagCache", () => {
  it("devuelve undefined en un miss", () => {
    const cache = createInMemoryFlagCache();
    expect(cache.get(key)).toBeUndefined();
  });

  it("devuelve el valor cacheado dentro del TTL", () => {
    const cache = createInMemoryFlagCache(1_000);
    cache.set(key, makeEvaluation(true));
    expect(cache.get(key)).toMatchObject({ value: true });
  });

  it("expira después del TTL", () => {
    vi.useFakeTimers();
    try {
      const cache = createInMemoryFlagCache(1_000);
      cache.set(key, makeEvaluation(true));
      vi.advanceTimersByTime(1_001);
      expect(cache.get(key)).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("invalidate() borra solo la entrada puntual", () => {
    const cache = createInMemoryFlagCache();
    const otherKey = { flagKey: "beta.dashboard_v2", tenantId: "tenant-2" };
    cache.set(key, makeEvaluation(true));
    cache.set(otherKey, makeEvaluation(false));
    cache.invalidate(key);
    expect(cache.get(key)).toBeUndefined();
    expect(cache.get(otherKey)).toMatchObject({ value: false });
  });

  it("invalidateAll() borra todo", () => {
    const cache = createInMemoryFlagCache();
    cache.set(key, makeEvaluation(true));
    cache.invalidateAll();
    expect(cache.get(key)).toBeUndefined();
  });
});
