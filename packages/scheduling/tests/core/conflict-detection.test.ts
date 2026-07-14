import { describe, expect, it } from "vitest";
import { overlaps, findConflicts } from "../../src/core/conflict-detection.js";
import type { Appointment } from "../../src/types.js";

function appt(overrides: Partial<Appointment> = {}): Appointment {
  return {
    id: "a1",
    ownerId: "owner-1",
    startsAt: "2026-07-14T10:00:00.000Z",
    endsAt: "2026-07-14T10:30:00.000Z",
    timeZone: "America/Argentina/Buenos_Aires",
    status: "scheduled",
    title: "Turno",
    createdAt: "2026-07-01T00:00:00.000Z",
    updatedAt: "2026-07-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("overlaps", () => {
  it("detecta solapamiento directo", () => {
    const a = { startsAt: "2026-07-14T10:00:00.000Z", endsAt: "2026-07-14T10:30:00.000Z" };
    const b = { startsAt: "2026-07-14T10:15:00.000Z", endsAt: "2026-07-14T10:45:00.000Z" };
    expect(overlaps(a, b)).toBe(true);
  });

  it("no detecta solapamiento cuando los rangos son adyacentes sin buffer", () => {
    const a = { startsAt: "2026-07-14T10:00:00.000Z", endsAt: "2026-07-14T10:30:00.000Z" };
    const b = { startsAt: "2026-07-14T10:30:00.000Z", endsAt: "2026-07-14T11:00:00.000Z" };
    expect(overlaps(a, b)).toBe(false);
  });

  it("detecta conflicto por buffer aunque los rangos no se toquen", () => {
    const a = { startsAt: "2026-07-14T10:00:00.000Z", endsAt: "2026-07-14T10:30:00.000Z" };
    const b = { startsAt: "2026-07-14T10:35:00.000Z", endsAt: "2026-07-14T11:00:00.000Z" };
    expect(overlaps(a, b, 10)).toBe(true);
    expect(overlaps(a, b, 0)).toBe(false);
  });
});

describe("findConflicts", () => {
  it("ignora turnos de otro owner y sin recurso compartido", () => {
    const candidate = {
      ownerId: "owner-1",
      startsAt: "2026-07-14T10:00:00.000Z",
      endsAt: "2026-07-14T10:30:00.000Z",
    };
    const existing = [appt({ ownerId: "owner-2" })];
    expect(findConflicts(candidate, existing)).toEqual([]);
  });

  it("detecta conflicto por mismo owner", () => {
    const candidate = {
      ownerId: "owner-1",
      startsAt: "2026-07-14T10:15:00.000Z",
      endsAt: "2026-07-14T10:45:00.000Z",
    };
    const existing = [appt({ id: "a2", ownerId: "owner-1" })];
    expect(findConflicts(candidate, existing).map((a) => a.id)).toEqual(["a2"]);
  });

  it("detecta conflicto por recurso compartido aunque el owner difiera", () => {
    const candidate = {
      ownerId: "owner-1",
      resourceIds: ["sala-2"],
      startsAt: "2026-07-14T10:15:00.000Z",
      endsAt: "2026-07-14T10:45:00.000Z",
    };
    const existing = [appt({ id: "a3", ownerId: "owner-2", resourceIds: ["sala-2"] })];
    expect(findConflicts(candidate, existing).map((a) => a.id)).toEqual(["a3"]);
  });
});
