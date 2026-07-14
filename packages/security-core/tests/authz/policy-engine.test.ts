import { describe, it, expect, beforeEach } from "vitest";
import { can } from "../../src/authz/policy-engine.js";
import { registerPolicy, __clearPolicyRegistryForTests } from "../../src/authz/registry.js";
import type { Subject } from "../../src/authz/types.js";

function subject(overrides: Partial<Subject> = {}): Subject {
  return {
    id: "u1",
    email: "u1@example.com",
    permissions: [],
    roles: [],
    aal: "aal1",
    aalAuthenticatedAt: null,
    ...overrides,
  };
}

describe("can()", () => {
  beforeEach(() => {
    __clearPolicyRegistryForTests();
  });

  it("deniega si el subject no tiene el permiso base (RBAC puro)", async () => {
    const s = subject({ permissions: [] });
    await expect(can(s, "invoices.delete", {})).resolves.toBe(false);
  });

  it("permite si el subject tiene el permiso y no hay PolicyFn registrada (RBAC puro)", async () => {
    const s = subject({ permissions: ["invoices.delete"] });
    await expect(can(s, "invoices.delete", {})).resolves.toBe(true);
  });

  it("aplica la PolicyFn registrada como segundo filtro (ABAC)", async () => {
    registerPolicy<{ ownerId: string }>("invoices.delete", (subj, _action, resource) => resource.ownerId === subj.id);

    const s = subject({ id: "owner-1", permissions: ["invoices.delete"] });
    await expect(can(s, "invoices.delete", { ownerId: "owner-1" })).resolves.toBe(true);
    await expect(can(s, "invoices.delete", { ownerId: "owner-2" })).resolves.toBe(false);
  });

  it("deniega si tiene el permiso pero la PolicyFn (ReBAC) resuelve false", async () => {
    registerPolicy<{ teamId: string }>("teams.manage", async (_subj, _action, resource) => {
      const subjectTeams = ["team-a"];
      return subjectTeams.includes(resource.teamId);
    });

    const s = subject({ permissions: ["teams.manage"] });
    await expect(can(s, "teams.manage", { teamId: "team-a" })).resolves.toBe(true);
    await expect(can(s, "teams.manage", { teamId: "team-b" })).resolves.toBe(false);
  });

  it("no evalúa la PolicyFn si el permiso base ya falla (deny-by-default barato)", async () => {
    let called = false;
    registerPolicy("docs.read", () => {
      called = true;
      return true;
    });

    const s = subject({ permissions: [] });
    await expect(can(s, "docs.read", {})).resolves.toBe(false);
    expect(called).toBe(false);
  });
});
