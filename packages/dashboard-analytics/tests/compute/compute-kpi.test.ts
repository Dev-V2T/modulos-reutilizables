import { describe, expect, it } from "vitest";
import { computeKpi } from "../../src/compute/compute-kpi.js";
import { KpiRegistry } from "../../src/registry/kpi-registry.js";
import { InMemoryKpiCache } from "../../src/cache/kpi-cache.js";
import { createFakeKpiSubject } from "../../src/testing/fakes.js";
import { DashboardAnalyticsError } from "../../src/errors.js";
import type { KpiDefinition } from "../../src/types.js";

function registryWith(def: Partial<KpiDefinition<unknown>> = {}): KpiRegistry {
  const registry = new KpiRegistry();
  registry.register<unknown>({
    id: "ventas.monto_total",
    label: "Monto total de ventas",
    unit: "currency",
    currency: "ARS",
    aggregation: "sum",
    defaultPeriod: "mtd",
    scopePermissions: { own: "kpis.ventas.view.own" },
    dataProvider: async () => ({ value: 1000, previousValue: 800 }),
    ...def,
  });
  return registry;
}

describe("computeKpi", () => {
  it("lanza KPI_NOT_FOUND para un kpiId no registrado", async () => {
    const subject = createFakeKpiSubject({ permissions: ["kpis.ventas.view.own"] });
    await expect(computeKpi(subject, { kpiId: "no.existe" }, { registry: new KpiRegistry() })).rejects.toMatchObject({
      code: "KPI_NOT_FOUND",
    });
  });

  it("calcula value/trend delegando en el dataProvider registrado", async () => {
    const subject = createFakeKpiSubject({ permissions: ["kpis.ventas.view.own"] });
    const value = await computeKpi(subject, { kpiId: "ventas.monto_total" }, { registry: registryWith() });
    expect(value.value).toBe(1000);
    expect(value.trend).toBe("up");
    expect(value.scope).toEqual({ type: "own", subjectIds: [subject.id], key: subject.id });
    expect(value.stale).toBe(false);
  });

  it("sirve desde cache si hay una entrada vigente, sin llamar al dataProvider de nuevo", async () => {
    const subject = createFakeKpiSubject({ permissions: ["kpis.ventas.view.own"] });
    let calls = 0;
    const registry = registryWith({
      dataProvider: async () => {
        calls += 1;
        return { value: 42, previousValue: 40 };
      },
    });
    const cache = new InMemoryKpiCache();
    const deps = { registry, cache };

    const first = await computeKpi(subject, { kpiId: "ventas.monto_total" }, deps);
    const second = await computeKpi(subject, { kpiId: "ventas.monto_total" }, deps);

    expect(calls).toBe(1);
    expect(second.value).toBe(first.value);
  });

  it("degrada a stale=true si el dataProvider falla pero hay una entrada vencida en cache", async () => {
    const subject = createFakeKpiSubject({ permissions: ["kpis.ventas.view.own"] });
    let shouldFail = false;
    const registry = registryWith({
      refreshIntervalSeconds: 0.001, // vence casi inmediatamente
      dataProvider: async () => {
        if (shouldFail) throw new Error("fuente de datos caída");
        return { value: 42, previousValue: 40 };
      },
    });
    const cache = new InMemoryKpiCache();
    const deps = { registry, cache };

    await computeKpi(subject, { kpiId: "ventas.monto_total" }, deps);
    await new Promise((resolve) => setTimeout(resolve, 5));
    shouldFail = true;

    const value = await computeKpi(subject, { kpiId: "ventas.monto_total" }, deps);
    expect(value.stale).toBe(true);
    expect(value.value).toBe(42);
  });

  it("propaga PROVIDER_ERROR si el dataProvider falla y no hay ninguna entrada previa en cache", async () => {
    const subject = createFakeKpiSubject({ permissions: ["kpis.ventas.view.own"] });
    const registry = registryWith({
      dataProvider: async () => {
        throw new Error("fuente de datos caída");
      },
    });
    await expect(computeKpi(subject, { kpiId: "ventas.monto_total" }, { registry })).rejects.toBeInstanceOf(
      DashboardAnalyticsError
    );
  });
});
