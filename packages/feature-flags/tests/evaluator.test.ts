import { describe, expect, it } from "vitest";
import { resolveFlagValue, resolveMissingFlag } from "../src/evaluator.js";
import type { FlagDefinition, FlagOverride } from "../src/types.js";

function makeDefinition(overrides: Partial<FlagDefinition<boolean>> = {}): FlagDefinition<boolean> {
  return {
    key: "beta.dashboard_v2",
    kind: "release",
    description: "Dashboard v2 en beta",
    defaultValue: false,
    enabled: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    updatedBy: null,
    ...overrides,
  };
}

function makeOverride(overrides: Partial<FlagOverride<boolean>> = {}): FlagOverride<boolean> {
  return {
    flagKey: "beta.dashboard_v2",
    tenantId: "tenant-1",
    value: true,
    enabled: true,
    reason: "Cliente piloto del programa beta",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    updatedBy: "admin-1",
    ...overrides,
  };
}

describe("resolveFlagValue", () => {
  it("devuelve defaultValue con reason DEFAULT cuando no hay override", () => {
    const result = resolveFlagValue(makeDefinition(), undefined);
    expect(result).toMatchObject({ value: false, reason: "DEFAULT" });
  });

  it("devuelve el valor del override con reason TENANT_OVERRIDE cuando aplica", () => {
    const result = resolveFlagValue(makeDefinition(), makeOverride());
    expect(result).toMatchObject({ value: true, reason: "TENANT_OVERRIDE" });
  });

  it("el kill switch GLOBAL gana incluso con un override enabled:true", () => {
    const result = resolveFlagValue(makeDefinition({ enabled: false }), makeOverride({ enabled: true }));
    expect(result).toMatchObject({ value: false, reason: "GLOBAL_DISABLED" });
  });

  it("el kill switch de TENANT cae a defaultValue sin afectar otros tenants", () => {
    const result = resolveFlagValue(makeDefinition(), makeOverride({ enabled: false }));
    expect(result).toMatchObject({ value: false, reason: "TENANT_DISABLED" });
  });
});

describe("resolveMissingFlag", () => {
  it("nunca lanza y devuelve el fallback explícito del caller", () => {
    const result = resolveMissingFlag("no.existe", false);
    expect(result).toMatchObject({ flagKey: "no.existe", value: false, reason: "STATIC_DEFAULT" });
  });
});
