import { describe, expect, it } from "vitest";
import { calcKpiComparison } from "../../src/compute/comparison.js";

describe("calcKpiComparison", () => {
  it("sin valor previo, devuelve nulls y trend 'flat'", () => {
    expect(calcKpiComparison(100, null)).toEqual({ deltaAbs: null, deltaPct: null, trend: "flat" });
    expect(calcKpiComparison(100, undefined)).toEqual({ deltaAbs: null, deltaPct: null, trend: "flat" });
  });

  it("calcula deltaAbs/deltaPct/trend para un aumento", () => {
    expect(calcKpiComparison(150, 100)).toEqual({ deltaAbs: 50, deltaPct: 50, trend: "up" });
  });

  it("calcula para una baja", () => {
    expect(calcKpiComparison(80, 100)).toEqual({ deltaAbs: -20, deltaPct: -20, trend: "down" });
  });

  it("sin cambio, trend 'flat' y deltaPct 0", () => {
    expect(calcKpiComparison(100, 100)).toEqual({ deltaAbs: 0, deltaPct: 0, trend: "flat" });
  });

  it("previousValue 0 y value !=0: deltaPct null (evita Infinity)", () => {
    const result = calcKpiComparison(50, 0);
    expect(result.deltaAbs).toBe(50);
    expect(result.deltaPct).toBeNull();
    expect(result.trend).toBe("up");
  });

  it("previousValue 0 y value 0: deltaPct 0, trend flat", () => {
    expect(calcKpiComparison(0, 0)).toEqual({ deltaAbs: 0, deltaPct: 0, trend: "flat" });
  });
});
