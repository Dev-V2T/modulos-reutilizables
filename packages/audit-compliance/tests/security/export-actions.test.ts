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
import { createSelfDataExportAction, createAdminDataExportAction } from "../../src/security/export-actions.js";
import type { ExportableResource } from "../../src/erasure/types.js";

describe("createSelfDataExportAction()", () => {
  beforeEach(() => {
    resetPolicyRegistry();
  });

  it("devuelve FORBIDDEN sin el permiso de la acción", async () => {
    const { sink } = createInMemoryAuditSink();
    const resources: ExportableResource[] = [{ resourceType: "profile", collect: async () => [{ ok: true }] }];
    const subject = createFakeSubject({ permissions: [] });

    const action = createSelfDataExportAction({
      action: "gdpr:self:export",
      exportConfig: { resources, auditSink: sink },
      deps: { getCurrentUser: async () => subject, auditSink: sink },
    });

    const result = await action({});
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("FORBIDDEN");
  });

  it("no requiere MFA por defecto y exporta los datos del propio subject", async () => {
    const { sink } = createInMemoryAuditSink();
    const resources: ExportableResource[] = [
      { resourceType: "profile", collect: async (subjectId) => [{ subjectId }] },
    ];
    const subject = createFakeSubject({ id: "user-1", permissions: ["gdpr:self:export"], aal: "aal1" });

    const action = createSelfDataExportAction({
      action: "gdpr:self:export",
      exportConfig: { resources, auditSink: sink },
      deps: { getCurrentUser: async () => subject, auditSink: sink },
    });

    const result = await action({});
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.subjectId).toBe("user-1");
      expect(result.data.resources.profile).toEqual([{ subjectId: "user-1" }]);
    }
  });

  it("rechaza (VALIDATION_ERROR) cualquier campo extra en el input (schema vacío .strict())", async () => {
    const { sink } = createInMemoryAuditSink();
    const subject = createFakeSubject({ permissions: ["gdpr:self:export"] });
    const action = createSelfDataExportAction({
      action: "gdpr:self:export",
      exportConfig: { resources: [], auditSink: sink },
      deps: { getCurrentUser: async () => subject, auditSink: sink },
    });

    const result = await action({ subjectId: "otro" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("VALIDATION_ERROR");
  });
});

describe("createAdminDataExportAction()", () => {
  beforeEach(() => {
    resetPolicyRegistry();
  });

  it("requiere MFA fresco por defecto", async () => {
    const { sink } = createInMemoryAuditSink();
    const subject = createFakeSubject({ permissions: ["gdpr:admin:export"], aal: "aal1" });
    const action = createAdminDataExportAction({
      action: "gdpr:admin:export",
      exportConfig: { resources: [], auditSink: sink },
      deps: { getCurrentUser: async () => subject, auditSink: sink },
    });

    const result = await action({ subjectId: "00000000-0000-0000-0000-0000000000aa" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("MFA_REQUIRED");
  });

  it("con MFA fresco, exporta los datos del subjectId indicado (no del operador)", async () => {
    const { sink } = createInMemoryAuditSink();
    const resources: ExportableResource[] = [
      { resourceType: "profile", collect: async (subjectId) => [{ subjectId }] },
    ];
    const operador = createFakeSubject({
      id: "operator-1",
      permissions: ["gdpr:admin:export"],
      aal: "aal2",
      aalAuthenticatedAt: new Date().toISOString(),
    });

    const action = createAdminDataExportAction({
      action: "gdpr:admin:export",
      exportConfig: { resources, auditSink: sink },
      deps: { getCurrentUser: async () => operador, auditSink: sink },
    });

    const result = await action({ subjectId: "00000000-0000-0000-0000-0000000000aa" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.subjectId).toBe("00000000-0000-0000-0000-0000000000aa");
      expect(result.data.resources.profile).toEqual([{ subjectId: "00000000-0000-0000-0000-0000000000aa" }]);
    }
  });
});
