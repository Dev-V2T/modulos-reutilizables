import { describe, expect, it } from "vitest";
import { createFakeSubject } from "@modulos/security-core/testing";
import { createDocumentAccessPolicy } from "../../src/access/policy.js";
import { createInMemoryAclStore, createFakeTeamMembershipResolver } from "../../src/testing/fakes.js";

describe("createDocumentAccessPolicy", () => {
  it("permite al dueño del documento sin necesitar una entrada de ACL", async () => {
    const policy = createDocumentAccessPolicy("view", { lookup: createInMemoryAclStore() });
    const subject = createFakeSubject({ id: "owner-1" });

    const allowed = await policy(subject, "documents.view", { id: "doc-1", ownerId: "owner-1" }, {
      now: new Date(),
    });

    expect(allowed).toBe(true);
  });

  it("deniega por defecto sin bypass de dueño ni entradas de ACL", async () => {
    const policy = createDocumentAccessPolicy("view", { lookup: createInMemoryAclStore() });
    const subject = createFakeSubject({ id: "user-2" });

    const allowed = await policy(subject, "documents.view", { id: "doc-1", ownerId: "owner-1" }, {
      now: new Date(),
    });

    expect(allowed).toBe(false);
  });

  it("permite a un principal 'user' con una entrada de ACL directa", async () => {
    const aclStore = createInMemoryAclStore([
      {
        id: "acl-1",
        documentId: "doc-1",
        principalType: "user",
        principalId: "user-2",
        permission: "view",
        grantedBy: "owner-1",
        grantedAt: "2026-07-01T00:00:00.000Z",
      },
    ]);
    const policy = createDocumentAccessPolicy("view", { lookup: aclStore });
    const subject = createFakeSubject({ id: "user-2" });

    const allowed = await policy(subject, "documents.view", { id: "doc-1", ownerId: "owner-1" }, {
      now: new Date(),
    });

    expect(allowed).toBe(true);
  });

  it("permite a un principal 'team' solo si se provee un teamMembershipResolver que confirma pertenencia", async () => {
    const aclStore = createInMemoryAclStore([
      {
        id: "acl-1",
        documentId: "doc-1",
        principalType: "team",
        principalId: "team-legal",
        permission: "view",
        grantedBy: "owner-1",
        grantedAt: "2026-07-01T00:00:00.000Z",
      },
    ]);
    const teamMembershipResolver = createFakeTeamMembershipResolver({
      "team-legal": ["user-3"],
    });
    const policy = createDocumentAccessPolicy("view", { lookup: aclStore, teamMembershipResolver });

    const member = createFakeSubject({ id: "user-3" });
    const nonMember = createFakeSubject({ id: "user-4" });

    expect(
      await policy(member, "documents.view", { id: "doc-1", ownerId: "owner-1" }, { now: new Date() })
    ).toBe(true);
    expect(
      await policy(nonMember, "documents.view", { id: "doc-1", ownerId: "owner-1" }, {
        now: new Date(),
      })
    ).toBe(false);
  });
});
