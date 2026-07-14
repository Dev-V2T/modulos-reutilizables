import { describe, it, expect } from "vitest";
import { createFakeSubject } from "@modulos/security-core/testing";
import {
  createOrgScopedPolicy,
  createOrgHierarchyPolicy,
  type MembershipLookup,
} from "../../src/policies/register-policies.js";
import type { HierarchyNode } from "../../src/types.js";

// holding -> subsidiaria
const nodes: HierarchyNode[] = [
  { id: "holding", parentId: null },
  { id: "subsidiaria", parentId: "holding" },
];

function fakeLookup(memberships: Record<string, string[]>): MembershipLookup {
  return {
    async isOrgMember(userId, organizationId) {
      return (memberships[organizationId] ?? []).includes(userId);
    },
    async loadOrganizationNodes() {
      return nodes;
    },
  };
}

describe("createOrgScopedPolicy", () => {
  it("permite si el subject es miembro de ESA organización exacta", async () => {
    const policy = createOrgScopedPolicy(fakeLookup({ subsidiaria: ["u1"] }));
    const subject = createFakeSubject({ id: "u1" });
    await expect(policy(subject, "team.create", { organizationId: "subsidiaria" }, { now: new Date() })).resolves.toBe(
      true
    );
  });

  it("no escala a la organización padre", async () => {
    const policy = createOrgScopedPolicy(fakeLookup({ holding: ["u1"] }));
    const subject = createFakeSubject({ id: "u1" });
    await expect(
      policy(subject, "team.create", { organizationId: "subsidiaria" }, { now: new Date() })
    ).resolves.toBe(false);
  });
});

describe("createOrgHierarchyPolicy", () => {
  it("permite si el subject es miembro de un ANCESTRO de la organización del recurso", async () => {
    const policy = createOrgHierarchyPolicy(fakeLookup({ holding: ["u1"] }));
    const subject = createFakeSubject({ id: "u1" });
    await expect(
      policy(subject, "team.create", { organizationId: "subsidiaria" }, { now: new Date() })
    ).resolves.toBe(true);
  });

  it("deniega si no es miembro ni de la organización ni de ningún ancestro", async () => {
    const policy = createOrgHierarchyPolicy(fakeLookup({ holding: ["u2"] }));
    const subject = createFakeSubject({ id: "u1" });
    await expect(
      policy(subject, "team.create", { organizationId: "subsidiaria" }, { now: new Date() })
    ).resolves.toBe(false);
  });

  it("un admin de la subsidiaria NO gana acceso a la holding (la relación no es simétrica)", async () => {
    const policy = createOrgHierarchyPolicy(fakeLookup({ subsidiaria: ["u1"] }));
    const subject = createFakeSubject({ id: "u1" });
    await expect(
      policy(subject, "org.update", { organizationId: "holding" }, { now: new Date() })
    ).resolves.toBe(false);
  });
});
