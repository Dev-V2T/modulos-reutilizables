import { describe, it, expect } from "vitest";
import { orgRoleRank, isAtLeastOrgRole, ORG_ROLES } from "../src/roles.js";

describe("orgRoleRank", () => {
  it("respeta el orden viewer < member < admin < owner", () => {
    const ranks = ORG_ROLES.map(orgRoleRank);
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
  });

  it("un rol desconocido rankea por debajo de todos los conocidos", () => {
    expect(orgRoleRank("rol-inventado")).toBeLessThan(orgRoleRank("viewer"));
  });
});

describe("isAtLeastOrgRole", () => {
  it("true si el rol iguala o supera el mínimo", () => {
    expect(isAtLeastOrgRole("admin", "member")).toBe(true);
    expect(isAtLeastOrgRole("admin", "admin")).toBe(true);
  });

  it("false si el rol es menor al mínimo", () => {
    expect(isAtLeastOrgRole("member", "admin")).toBe(false);
  });

  it("false para un rol custom no reconocido contra cualquier mínimo conocido", () => {
    expect(isAtLeastOrgRole("rol-inventado", "viewer")).toBe(false);
  });
});
