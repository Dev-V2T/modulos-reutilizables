import { describe, expect, it } from "vitest";
import { REOPEN_WINDOW_DAYS, ticketStatusMachine, type TicketStateResource } from "../src/state-machine.js";

function resource(overrides: Partial<TicketStateResource> = {}): TicketStateResource {
  return { id: "ticket-1", assigneeId: null, closedAt: null, ...overrides };
}

describe("ticketStatusMachine", () => {
  it("expone todos los estados y arranca en 'new'", () => {
    expect(ticketStatusMachine.initial).toBe("new");
    expect(ticketStatusMachine.states).toEqual([
      "new",
      "open",
      "in_progress",
      "waiting_on_requester",
      "on_hold",
      "resolved",
      "closed",
      "cancelled",
    ]);
  });

  it("rechaza 'assign' si el ticket todavía no tiene assigneeId", async () => {
    const result = await ticketStatusMachine.resolveTransition({
      from: "new",
      name: "assign",
      resource: resource({ assigneeId: null }),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("GUARD_REJECTED");
  });

  it("permite 'assign' una vez que assigneeId ya está grabado", async () => {
    const result = await ticketStatusMachine.resolveTransition({
      from: "new",
      name: "assign",
      resource: resource({ assigneeId: "agent-1" }),
    });
    expect(result).toEqual({ ok: true, to: "open" });
  });

  it("rechaza 'cancel' sin un reason no vacío", async () => {
    const result = await ticketStatusMachine.resolveTransition({
      from: "open",
      name: "cancel",
      resource: resource(),
      context: {},
    });
    expect(result.ok).toBe(false);
  });

  it("permite 'cancel' con un reason no vacío", async () => {
    const result = await ticketStatusMachine.resolveTransition({
      from: "open",
      name: "cancel",
      resource: resource(),
      context: { reason: "Duplicado del ticket #123" },
    });
    expect(result).toEqual({ ok: true, to: "cancelled" });
  });

  it("no permite 'cancel' desde un estado terminal (closed)", async () => {
    const result = await ticketStatusMachine.resolveTransition({
      from: "closed",
      name: "cancel",
      resource: resource(),
      context: { reason: "cualquiera" },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("UNKNOWN_TRANSITION");
  });

  it("permite 'reopen' desde 'resolved' sin restricción de ventana", async () => {
    const result = await ticketStatusMachine.resolveTransition({
      from: "resolved",
      name: "reopen",
      resource: resource({ closedAt: null }),
    });
    expect(result).toEqual({ ok: true, to: "in_progress" });
  });

  it("permite 'reopen' desde 'closed' dentro de la ventana de reapertura", async () => {
    const now = new Date("2026-07-14T00:00:00.000Z");
    const closedAt = new Date(now.getTime() - (REOPEN_WINDOW_DAYS - 1) * 24 * 60 * 60 * 1000);
    const result = await ticketStatusMachine.resolveTransition({
      from: "closed",
      name: "reopen",
      resource: resource({ closedAt }),
      now,
    });
    expect(result).toEqual({ ok: true, to: "in_progress" });
  });

  it("rechaza 'reopen' desde 'closed' fuera de la ventana de reapertura", async () => {
    const now = new Date("2026-07-14T00:00:00.000Z");
    const closedAt = new Date(now.getTime() - (REOPEN_WINDOW_DAYS + 1) * 24 * 60 * 60 * 1000);
    const result = await ticketStatusMachine.resolveTransition({
      from: "closed",
      name: "reopen",
      resource: resource({ closedAt }),
      now,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("GUARD_REJECTED");
  });
});
