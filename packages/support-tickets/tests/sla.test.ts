import { describe, expect, it } from "vitest";
import { DEFAULT_SLA_POLICY, computeSlaDueDates, isFirstResponseBreached, isResolutionBreached } from "../src/sla.js";

describe("computeSlaDueDates", () => {
  it("calcula los límites de SLA para prioridad 'urgent' sobre DEFAULT_SLA_POLICY", () => {
    const createdAt = new Date("2026-07-14T10:00:00.000Z");
    const due = computeSlaDueDates("urgent", createdAt);
    expect(due.slaFirstResponseDueAt.toISOString()).toBe("2026-07-14T10:30:00.000Z");
    expect(due.slaResolutionDueAt.toISOString()).toBe("2026-07-14T14:00:00.000Z");
  });

  it("respeta una SlaPolicy custom en vez de la default", () => {
    const createdAt = new Date("2026-07-14T00:00:00.000Z");
    const custom = {
      ...DEFAULT_SLA_POLICY,
      low: { firstResponseMinutes: 1, resolutionMinutes: 2 },
    };
    const due = computeSlaDueDates("low", createdAt, custom);
    expect(due.slaFirstResponseDueAt.toISOString()).toBe("2026-07-14T00:01:00.000Z");
    expect(due.slaResolutionDueAt.toISOString()).toBe("2026-07-14T00:02:00.000Z");
  });
});

describe("isFirstResponseBreached / isResolutionBreached", () => {
  const due = new Date("2026-07-14T12:00:00.000Z");

  it("es false si todavía no se llegó al due date", () => {
    expect(
      isFirstResponseBreached({
        slaFirstResponseDueAt: due,
        firstRespondedAt: null,
        now: new Date("2026-07-14T11:00:00.000Z"),
      })
    ).toBe(false);
  });

  it("es true si se pasó el due date y todavía no hubo respuesta", () => {
    expect(
      isFirstResponseBreached({
        slaFirstResponseDueAt: due,
        firstRespondedAt: null,
        now: new Date("2026-07-14T13:00:00.000Z"),
      })
    ).toBe(true);
  });

  it("es false si ya hubo respuesta, sin importar `now`", () => {
    expect(
      isFirstResponseBreached({
        slaFirstResponseDueAt: due,
        firstRespondedAt: new Date("2026-07-14T11:30:00.000Z"),
        now: new Date("2026-07-14T13:00:00.000Z"),
      })
    ).toBe(false);
  });

  it("isResolutionBreached sigue la misma lógica con resolvedAt", () => {
    expect(
      isResolutionBreached({
        slaResolutionDueAt: due,
        resolvedAt: null,
        now: new Date("2026-07-14T13:00:00.000Z"),
      })
    ).toBe(true);
    expect(
      isResolutionBreached({
        slaResolutionDueAt: due,
        resolvedAt: new Date("2026-07-14T09:00:00.000Z"),
        now: new Date("2026-07-14T13:00:00.000Z"),
      })
    ).toBe(false);
  });
});
