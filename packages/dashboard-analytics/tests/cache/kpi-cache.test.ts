import { describe, expect, it, vi } from "vitest";
import { InMemoryKpiCache, buildKpiCacheKey } from "../../src/cache/kpi-cache.js";
import type { KpiValue } from "../../src/types.js";

function fakeValue(): KpiValue {
  return {
    kpiId: "ventas.monto_total",
    value: 100,
    previousValue: 80,
    deltaAbs: 20,
    deltaPct: 25,
    trend: "up",
    unit: "currency",
    currency: "ARS",
    scope: { type: "own", subjectIds: ["u1"], key: "u1" },
    period: {
      preset: "mtd",
      startIso: "2026-07-01T00:00:00.000Z",
      endIso: "2026-07-14T00:00:00.000Z",
      previousStartIso: "2026-06-18T00:00:00.000Z",
      previousEndIso: "2026-07-01T00:00:00.000Z",
      timeZone: "UTC",
    },
    computedAt: new Date().toISOString(),
    stale: false,
  };
}

describe("buildKpiCacheKey", () => {
  it("es determinística para el mismo kpi+scope+período", () => {
    const value = fakeValue();
    const key1 = buildKpiCacheKey(value.kpiId, value.scope, value.period);
    const key2 = buildKpiCacheKey(value.kpiId, value.scope, value.period);
    expect(key1).toBe(key2);
  });

  it("difiere entre dos scopes 'own' distintos", () => {
    const value = fakeValue();
    const keyA = buildKpiCacheKey(value.kpiId, { type: "own", key: "u1" }, value.period);
    const keyB = buildKpiCacheKey(value.kpiId, { type: "own", key: "u2" }, value.period);
    expect(keyA).not.toBe(keyB);
  });
});

describe("InMemoryKpiCache", () => {
  it("devuelve undefined si la clave no existe", async () => {
    const cache = new InMemoryKpiCache();
    expect(await cache.get("nope")).toBeUndefined();
  });

  it("guarda y devuelve una entrada vigente", async () => {
    const cache = new InMemoryKpiCache();
    const value = fakeValue();
    await cache.set("k1", { value, expiresAtMs: Date.now() + 60_000 });
    const entry = await cache.get("k1");
    expect(entry?.value.value).toBe(100);
  });

  it("una entrada vencida se devuelve igual (para fallback stale) y luego se elimina", async () => {
    vi.useFakeTimers();
    try {
      const cache = new InMemoryKpiCache();
      const value = fakeValue();
      await cache.set("k1", { value, expiresAtMs: Date.now() + 1000 });
      vi.advanceTimersByTime(2000);
      const entry = await cache.get("k1");
      expect(entry).toBeDefined();
      expect(cache.size).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
