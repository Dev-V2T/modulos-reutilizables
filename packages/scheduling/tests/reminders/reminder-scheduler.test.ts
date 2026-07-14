import { describe, expect, it } from "vitest";
import {
  buildRemindersForAppointment,
  computeReminderSendAt,
  selectDueReminders,
} from "../../src/reminders/reminder-scheduler.js";
import type { Reminder } from "../../src/types.js";

describe("computeReminderSendAt", () => {
  it("resta los minutos de offset al inicio del turno", () => {
    const sendAt = computeReminderSendAt("2026-07-14T10:00:00.000Z", 60);
    expect(sendAt).toBe("2026-07-14T09:00:00.000Z");
  });
});

describe("buildRemindersForAppointment", () => {
  it("arma un Reminder pendiente por cada regla", () => {
    const reminders = buildRemindersForAppointment(
      { id: "appt-1", startsAt: "2026-07-14T10:00:00.000Z" },
      [
        { channel: "email", offsetMinutesBeforeStart: 1440, templateId: "recordatorio-24h" },
        { channel: "sms", offsetMinutesBeforeStart: 60, templateId: "recordatorio-1h" },
      ]
    );

    expect(reminders).toHaveLength(2);
    expect(reminders[0]).toMatchObject({
      appointmentId: "appt-1",
      channel: "email",
      status: "pending",
    });
    expect(reminders[1]?.sendAt).toBe("2026-07-14T09:00:00.000Z");
  });
});

describe("selectDueReminders", () => {
  const base: Reminder = {
    id: "r1",
    appointmentId: "appt-1",
    channel: "email",
    offsetMinutesBeforeStart: 60,
    sendAt: "2026-07-14T09:00:00.000Z",
    status: "pending",
    templateId: "recordatorio-1h",
  };

  it("incluye solo pending con sendAt vencido", () => {
    const now = new Date("2026-07-14T09:30:00.000Z");
    const reminders: Reminder[] = [
      base,
      { ...base, id: "r2", sendAt: "2026-07-14T10:00:00.000Z" }, // aún no vence
      { ...base, id: "r3", status: "sent" }, // ya no está pending
    ];
    expect(selectDueReminders(reminders, now).map((r) => r.id)).toEqual(["r1"]);
  });
});
