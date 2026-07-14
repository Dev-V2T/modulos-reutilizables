import { describe, expect, it } from "vitest";
import { KpiRegistry } from "../../src/registry/kpi-registry.js";
import { createFakeKpiSubject } from "../../src/testing/fakes.js";
import type { KpiDefinition } from "../../src/types.js";

function def(overrides: Partial<KpiDefinition<unknown>> = {}): KpiDefinition<unknown> {
  return {
    id: "ventas.monto_total",
    label: "Monto total de ventas",
    unit: "count",
    aggregation: "sum",
    defaultPeriod: "mtd",
    scopePermissions: { own: "kpis.ventas.view.own" },
    dataProvider: async () => ({ value: 0 }),
    ...overrides,
  };
}

describe("KpiRegistry", () => {
  it("rechaza un registro duplicado sin allowOverride", () => {
    const registry = new KpiRegistry();
    registry.register(def());
    expect(() => registry.register(def())).toThrow();
  });

  it("permite sobrescribir con allowOverride: true", () => {
    const registry = new KpiRegistry();
    registry.register(def());
    expect(() => registry.register(def({ label: "otro label" }), { allowOverride: true })).not.toThrow();
    expect(registry.get("ventas.monto_total")?.label).toBe("otro label");
  });

  it("rechaza unit 'currency' sin currency", () => {
    const registry = new KpiRegistry();
    expect(() => registry.register(def({ unit: "currency" }))).toThrow();
  });

  it("rechaza un KPI sin ningún scopePermissions", () => {
    const registry = new KpiRegistry();
    expect(() => registry.register(def({ scopePermissions: {} }))).toThrow();
  });

  it("listForSubject solo devuelve KPIs con al menos un permiso de scope calzado", () => {
    const registry = new KpiRegistry();
    registry.register(def({ id: "a", scopePermissions: { own: "perm.a" } }));
    registry.register(def({ id: "b", scopePermissions: { own: "perm.b" } }));

    const subject = createFakeKpiSubject({ permissions: ["perm.a"] });
    const visible = registry.listForSubject(subject);

    expect(visible.map((d) => d.id)).toEqual(["a"]);
  });
});
