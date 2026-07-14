import { describe, expect, it } from "vitest";
import {
  buildAlertsForDocument,
  computeAlertSendAt,
  selectDueAlerts,
} from "../../src/alerts/alert-scheduler.js";
import type { RenewalAlert } from "../../src/types.js";

describe("computeAlertSendAt", () => {
  it("resta los días de offset a la fecha de vencimiento", () => {
    const sendAt = computeAlertSendAt("2026-08-01T00:00:00.000Z", 10);
    expect(sendAt).toBe("2026-07-22T00:00:00.000Z");
  });
});

describe("buildAlertsForDocument", () => {
  it("arma una RenewalAlert pendiente por cada regla", () => {
    const alerts = buildAlertsForDocument(
      { id: "doc-1", expiresAt: "2026-08-01T00:00:00.000Z" },
      [
        { offsetDays: 30, channel: "email", templateId: "renovacion-30d" },
        { offsetDays: 1, channel: "sms", templateId: "renovacion-1d" },
      ]
    );

    expect(alerts).toHaveLength(2);
    expect(alerts[0]).toMatchObject({ documentId: "doc-1", channel: "email", status: "pending" });
    expect(alerts[1]?.sendAt).toBe("2026-07-31T00:00:00.000Z");
  });

  it("devuelve un array vacío si el documento no tiene vencimiento", () => {
    const alerts = buildAlertsForDocument({ id: "doc-1", expiresAt: null }, [
      { offsetDays: 30, channel: "email", templateId: "renovacion-30d" },
    ]);
    expect(alerts).toEqual([]);
  });
});

describe("selectDueAlerts", () => {
  const base: RenewalAlert = {
    id: "a1",
    documentId: "doc-1",
    offsetDays: 30,
    sendAt: "2026-07-14T00:00:00.000Z",
    channel: "email",
    status: "pending",
    templateId: "renovacion-30d",
  };

  it("incluye solo pending con sendAt vencido", () => {
    const now = new Date("2026-07-14T12:00:00.000Z");
    const alerts: RenewalAlert[] = [
      base,
      { ...base, id: "a2", sendAt: "2026-08-01T00:00:00.000Z" }, // aún no vence
      { ...base, id: "a3", status: "sent" }, // ya no está pending
    ];
    expect(selectDueAlerts(alerts, now).map((a) => a.id)).toEqual(["a1"]);
  });
});
