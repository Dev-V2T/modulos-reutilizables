import { describe, it, expect } from "vitest";
import {
  assertNotLastOwner,
  isPromotion,
  assertTeamParentSameOrg,
  hasActiveOrgMembership,
} from "../../src/membership/rules.js";
import type { OrganizationMembership } from "../../src/types.js";

function membership(overrides: Partial<OrganizationMembership>): OrganizationMembership {
  return {
    id: "m1",
    organizationId: "org1",
    userId: "user1",
    role: "member",
    status: "active",
    joinedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("assertNotLastOwner", () => {
  it("lanza si es el único owner activo", () => {
    const members = [membership({ userId: "u1", role: "owner" })];
    expect(() => assertNotLastOwner(members, "u1", "org1")).toThrow(/único owner/);
  });

  it("no lanza si hay otro owner activo", () => {
    const members = [
      membership({ userId: "u1", role: "owner" }),
      membership({ id: "m2", userId: "u2", role: "owner" }),
    ];
    expect(() => assertNotLastOwner(members, "u1", "org1")).not.toThrow();
  });

  it("no lanza si el usuario no es owner", () => {
    const members = [membership({ userId: "u1", role: "member" })];
    expect(() => assertNotLastOwner(members, "u1", "org1")).not.toThrow();
  });

  it("ignora owners suspendidos al contar", () => {
    const members = [
      membership({ userId: "u1", role: "owner" }),
      membership({ id: "m2", userId: "u2", role: "owner", status: "suspended" }),
    ];
    expect(() => assertNotLastOwner(members, "u1", "org1")).toThrow();
  });

  it("no cuenta owners de otra organización", () => {
    const members = [
      membership({ userId: "u1", role: "owner", organizationId: "org1" }),
      membership({ id: "m2", userId: "u1", role: "owner", organizationId: "org2" }),
    ];
    expect(() => assertNotLastOwner(members, "u1", "org1")).toThrow();
  });
});

describe("isPromotion", () => {
  it("true cuando el rango sube", () => {
    expect(isPromotion("member", "admin")).toBe(true);
  });
  it("false cuando el rango baja o queda igual", () => {
    expect(isPromotion("admin", "member")).toBe(false);
    expect(isPromotion("admin", "admin")).toBe(false);
  });
});

describe("assertTeamParentSameOrg", () => {
  it("no lanza si no hay padre", () => {
    expect(() => assertTeamParentSameOrg({ organizationId: "org1" }, undefined)).not.toThrow();
  });

  it("no lanza si el padre es de la misma organización", () => {
    const parent = { id: "t1", organizationId: "org1", parentTeamId: null, name: "x", createdAt: "", archivedAt: null };
    expect(() => assertTeamParentSameOrg({ organizationId: "org1" }, parent)).not.toThrow();
  });

  it("lanza si el padre es de otra organización", () => {
    const parent = { id: "t1", organizationId: "org2", parentTeamId: null, name: "x", createdAt: "", archivedAt: null };
    expect(() => assertTeamParentSameOrg({ organizationId: "org1" }, parent)).toThrow(/otra organización/);
  });
});

describe("hasActiveOrgMembership", () => {
  it("true si hay una membresía activa", () => {
    const members = [membership({ userId: "u1", organizationId: "org1", status: "active" })];
    expect(hasActiveOrgMembership(members, "u1", "org1")).toBe(true);
  });

  it("false si está suspendida", () => {
    const members = [membership({ userId: "u1", organizationId: "org1", status: "suspended" })];
    expect(hasActiveOrgMembership(members, "u1", "org1")).toBe(false);
  });

  it("false si es de otra organización", () => {
    const members = [membership({ userId: "u1", organizationId: "org2", status: "active" })];
    expect(hasActiveOrgMembership(members, "u1", "org1")).toBe(false);
  });
});
