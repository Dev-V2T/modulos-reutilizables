import { describe, expect, it } from "vitest";
import { buildKpiRequestSchema } from "../../src/request/kpi-request-schema.js";

describe("buildKpiRequestSchema", () => {
  const schema = buildKpiRequestSchema(["ventas.monto_total", "ventas.cantidad"]);

  it("acepta un pedido mínimo válido", () => {
    const result = schema.safeParse({ kpiId: "ventas.monto_total" });
    expect(result.success).toBe(true);
  });

  it("rechaza un kpiId fuera de la whitelist", () => {
    const result = schema.safeParse({ kpiId: "algo.no_permitido" });
    expect(result.success).toBe(false);
  });

  it("rechaza campos extra (anti mass-assignment)", () => {
    const result = schema.safeParse({ kpiId: "ventas.monto_total", extraCampo: true });
    expect(result.success).toBe(false);
  });

  it("exige customPeriod cuando period es 'custom'", () => {
    const result = schema.safeParse({ kpiId: "ventas.monto_total", period: "custom" });
    expect(result.success).toBe(false);
  });

  it("acepta 'custom' con customPeriod presente", () => {
    const result = schema.safeParse({
      kpiId: "ventas.monto_total",
      period: "custom",
      customPeriod: { startIso: "2026-07-01T00:00:00.000Z", endIso: "2026-07-14T00:00:00.000Z" },
    });
    expect(result.success).toBe(true);
  });

  it("sin filtersSchema, rechaza cualquier filtro no vacío", () => {
    const result = schema.safeParse({ kpiId: "ventas.monto_total", filters: { region: "norte" } });
    expect(result.success).toBe(false);
  });
});
