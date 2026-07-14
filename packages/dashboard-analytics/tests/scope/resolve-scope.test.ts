import { describe, expect, it } from "vitest";
import { resolveKpiScope } from "../../src/scope/resolve-scope.js";
import { createFakeKpiSubject, createFakeScopeResolverDeps } from "../../src/testing/fakes.js";
import { DashboardAnalyticsError } from "../../src/errors.js";
import type { KpiDefinition } from "../../src/types.js";

function fakeDef(overrides: Partial<KpiDefinition<unknown>> = {}): KpiDefinition<unknown> {
  return {
    id: "ventas.monto_total",
    label: "Monto total de ventas",
    unit: "currency",
    currency: "ARS",
    aggregation: "sum",
    defaultPeriod: "mtd",
    scopePermissions: { own: "kpis.ventas.view.own", team: "kpis.ventas.view.team" },
    dataProvider: async () => ({ value: 0 }),
    ...overrides,
  };
}

describe("resolveKpiScope", () => {
  it("deniega 'own' sin el permiso explícito, aunque esté autenticado", async () => {
    const subject = createFakeKpiSubject({ permissions: [] });
    await expect(resolveKpiScope(subject, fakeDef(), "own")).rejects.toThrow(DashboardAnalyticsError);
  });

  it("resuelve 'own' a un scope de un solo subjectId", async () => {
    const subject = createFakeKpiSubject({ permissions: ["kpis.ventas.view.own"] });
    const scope = await resolveKpiScope(subject, fakeDef(), "own");
    expect(scope).toEqual({ type: "own", subjectIds: [subject.id], key: subject.id });
  });

  it("elige el scope más amplio permitido cuando no se pide uno explícito", async () => {
    const subject = createFakeKpiSubject({ permissions: ["kpis.ventas.view.own", "kpis.ventas.view.team"] });
    const deps = createFakeScopeResolverDeps({
      team: { [subject.id]: { key: "equipo-1", memberIds: [subject.id, "otro-user"] } },
    });
    const scope = await resolveKpiScope(subject, fakeDef(), undefined, deps);
    expect(scope.type).toBe("team");
    expect(scope.subjectIds).toContain("otro-user");
  });

  it("lanza SCOPE_NOT_DEFINED si el KPI no define ese nivel", async () => {
    const subject = createFakeKpiSubject({ permissions: ["kpis.ventas.view.org"] });
    await expect(resolveKpiScope(subject, fakeDef(), "org")).rejects.toMatchObject({ code: "SCOPE_NOT_DEFINED" });
  });

  it("lanza MISSING_SCOPE_RESOLVER si falta el resolver de team", async () => {
    const subject = createFakeKpiSubject({ permissions: ["kpis.ventas.view.team"] });
    await expect(resolveKpiScope(subject, fakeDef(), "team", {})).rejects.toMatchObject({
      code: "MISSING_SCOPE_RESOLVER",
    });
  });

  it("nunca resuelve 'custom' automáticamente", async () => {
    const subject = createFakeKpiSubject({ permissions: ["kpis.ventas.view.own"] });
    await expect(
      resolveKpiScope(subject, fakeDef({ scopePermissions: { custom: "kpis.ventas.view.custom" } }), "custom")
    ).rejects.toMatchObject({ code: "SCOPE_DENIED" });
  });
});
