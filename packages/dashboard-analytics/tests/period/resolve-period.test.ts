import { describe, expect, it } from "vitest";
import { resolvePeriod, DEFAULT_TIME_ZONE } from "../../src/period/resolve-period.js";
import { DashboardAnalyticsError } from "../../src/errors.js";

describe("resolvePeriod", () => {
  it("resuelve 'today' al inicio del día local en UTC-equivalente", () => {
    const now = new Date("2026-07-14T15:30:00.000Z"); // martes
    const period = resolvePeriod("today", { now, timeZone: "UTC" });
    expect(period.startIso).toBe("2026-07-14T00:00:00.000Z");
    expect(period.endIso).toBe(now.toISOString());
  });

  it("resuelve 'wtd' al lunes de la semana ISO en curso", () => {
    const now = new Date("2026-07-14T15:30:00.000Z"); // martes 14/07/2026
    const period = resolvePeriod("wtd", { now, timeZone: "UTC" });
    expect(period.startIso).toBe("2026-07-13T00:00:00.000Z"); // lunes
  });

  it("resuelve 'mtd'/'qtd'/'ytd' a los cortes de calendario esperados", () => {
    const now = new Date("2026-08-20T12:00:00.000Z");
    expect(resolvePeriod("mtd", { now, timeZone: "UTC" }).startIso).toBe("2026-08-01T00:00:00.000Z");
    expect(resolvePeriod("qtd", { now, timeZone: "UTC" }).startIso).toBe("2026-07-01T00:00:00.000Z");
    expect(resolvePeriod("ytd", { now, timeZone: "UTC" }).startIso).toBe("2026-01-01T00:00:00.000Z");
  });

  it("calcula el período anterior con la misma duración inmediatamente antes", () => {
    const now = new Date("2026-07-14T00:00:00.000Z");
    const period = resolvePeriod("last_7d", { now, timeZone: "UTC" });
    expect(period.startIso).toBe("2026-07-07T00:00:00.000Z");
    expect(period.previousEndIso).toBe(period.startIso);
    expect(period.previousStartIso).toBe("2026-06-30T00:00:00.000Z");
  });

  it("usa America/Argentina/Buenos_Aires como timeZone por defecto", () => {
    const period = resolvePeriod("today", { now: new Date() });
    expect(period.timeZone).toBe(DEFAULT_TIME_ZONE);
  });

  it("'custom' requiere customRange y lanza INVALID_PERIOD si falta", () => {
    expect(() => resolvePeriod("custom", {})).toThrow(DashboardAnalyticsError);
  });

  it("'custom' con start >= end lanza INVALID_PERIOD", () => {
    expect(() =>
      resolvePeriod("custom", {
        customRange: { startIso: "2026-07-14T00:00:00.000Z", endIso: "2026-07-13T00:00:00.000Z" },
      })
    ).toThrow(DashboardAnalyticsError);
  });
});
