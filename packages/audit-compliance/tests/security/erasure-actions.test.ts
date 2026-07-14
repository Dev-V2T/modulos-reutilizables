import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("next/headers", () => ({
  headers: async () =>
    new Map<string, string>([
      ["origin", "https://app.example.com"],
      ["host", "app.example.com"],
    ]),
}));

vi.mock("next/navigation", () => ({
  unstable_rethrow: (e: unknown) => {
    if (e instanceof Error && e.message === "__NEXT_REDIRECT__") throw e;
  },
}));

import { createFakeSubject, createInMemoryAuditSink, resetPolicyRegistry } from "@modulos/security-core/testing";
import { createSelfErasureAction, createAdminErasureAction } from "../../src/security/erasure-actions.js";
import type { ErasableResource } from "../../src/erasure/types.js";

describe("createSelfErasureAction()", () => {
  beforeEach(() => {
    resetPolicyRegistry();
  });

  it("requiere MFA fresco por defecto, incluso en el self-service (operación destructiva)", async () => {
    const { sink } = createInMemoryAuditSink();
    const subject = createFakeSubject({ id: "user-1", permissions: ["gdpr:self:erase"], aal: "aal1" });

    const action = createSelfErasureAction({
      action: "gdpr:self:erase",
      erasureConfig: { resources: [], auditSink: sink },
      deps: { getCurrentUser: async () => subject, auditSink: sink },
    });

    const result = await action({});
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("MFA_REQUIRED");
  });

  it("con MFA fresco, borra los datos del propio subject y respeta legal hold en un origen", async () => {
    const { sink } = createInMemoryAuditSink();
    const resources: ErasableResource[] = [
      { resourceType: "orders", erase: async () => ({ affected: 4 }) },
      {
        resourceType: "invoices",
        hasLegalHold: async () => true,
        erase: async () => ({ affected: 99 }),
      },
    ];
    const subject = createFakeSubject({
      id: "user-1",
      permissions: ["gdpr:self:erase"],
      aal: "aal2",
      aalAuthenticatedAt: new Date().toISOString(),
    });

    const action = createSelfErasureAction({
      action: "gdpr:self:erase",
      erasureConfig: { resources, auditSink: sink },
      deps: { getCurrentUser: async () => subject, auditSink: sink },
    });

    const result = await action({});
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.subjectId).toBe("user-1");
      expect(result.data.outcomes).toEqual([
        { resourceType: "orders", action: "erased", affected: 4 },
        {
          resourceType: "invoices",
          action: "skipped_legal_hold",
          affected: 0,
          message: "Legal hold activo y sin `anonymize` configurado: se conserva sin cambios.",
        },
      ]);
    }
  });
});

describe("createAdminErasureAction()", () => {
  beforeEach(() => {
    resetPolicyRegistry();
  });

  it("devuelve FORBIDDEN sin el permiso administrativo, aunque tenga el self-service", async () => {
    const { sink } = createInMemoryAuditSink();
    const subject = createFakeSubject({ permissions: ["gdpr:self:erase"], aal: "aal2", aalAuthenticatedAt: new Date().toISOString() });

    const action = createAdminErasureAction({
      action: "gdpr:admin:erase",
      erasureConfig: { resources: [], auditSink: sink },
      deps: { getCurrentUser: async () => subject, auditSink: sink },
    });

    const result = await action({ subjectId: "00000000-0000-0000-0000-0000000000aa" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("FORBIDDEN");
  });

  it("con permiso admin y MFA fresco, borra los datos del subjectId indicado", async () => {
    const { sink } = createInMemoryAuditSink();
    const resources: ErasableResource[] = [{ resourceType: "orders", erase: async () => ({ affected: 1 }) }];
    const operador = createFakeSubject({
      id: "operator-1",
      permissions: ["gdpr:admin:erase"],
      aal: "aal2",
      aalAuthenticatedAt: new Date().toISOString(),
    });

    const action = createAdminErasureAction({
      action: "gdpr:admin:erase",
      erasureConfig: { resources, auditSink: sink },
      deps: { getCurrentUser: async () => operador, auditSink: sink },
    });

    const result = await action({ subjectId: "00000000-0000-0000-0000-0000000000aa" });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.subjectId).toBe("00000000-0000-0000-0000-0000000000aa");
  });
});
