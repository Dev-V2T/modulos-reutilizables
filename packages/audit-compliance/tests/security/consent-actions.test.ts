import { describe, expect, it, vi, beforeEach } from "vitest";

// `authedAction()` (de @modulos/security-core) usa next/headers (origin check) y
// next/navigation (unstable_rethrow) a nivel de módulo. Se mockean acá con el
// mismo patrón que usa la propia test suite de security-core/notifications,
// para poder testear los wrappers sin un runtime de Next.js real.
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
import { createSelfConsentAction, createAdminConsentAction } from "../../src/security/consent-actions.js";
import { createInMemoryConsentStore } from "../../src/consent/consent-store.js";
import { createConsentService } from "../../src/consent/consent-service.js";

describe("createSelfConsentAction()", () => {
  beforeEach(() => {
    resetPolicyRegistry();
  });

  it("devuelve FORBIDDEN si el subject no tiene el permiso de la acción", async () => {
    const { sink } = createInMemoryAuditSink();
    const service = createConsentService({ store: createInMemoryConsentStore(), auditSink: sink });
    const subjectSinPermiso = createFakeSubject({ permissions: [] });

    const action = createSelfConsentAction({
      action: "consent:self:set",
      service,
      deps: { getCurrentUser: async () => subjectSinPermiso, auditSink: sink },
    });

    const result = await action({ purpose: "marketing_email", channel: "email", status: "granted" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("FORBIDDEN");
  });

  it("con permiso, usa SIEMPRE subject.id como subjectId, ignorando cualquier subjectId inyectado", async () => {
    const { sink } = createInMemoryAuditSink();
    const service = createConsentService({ store: createInMemoryConsentStore(), auditSink: sink });
    const subject = createFakeSubject({ id: "user-42", permissions: ["consent:self:set"] });

    const action = createSelfConsentAction({
      action: "consent:self:set",
      service,
      deps: { getCurrentUser: async () => subject, auditSink: sink },
    });

    // El schema es .strict(): un `subjectId` extra debe rechazarse como
    // VALIDATION_ERROR (mass-assignment), nunca colarse como el titular real.
    const result = await action({
      purpose: "marketing_email",
      channel: "email",
      status: "granted",
      subjectId: "otro-usuario",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("VALIDATION_ERROR");
  });

  it("cambia el consentimiento del propio subject y devuelve el ConsentRecord", async () => {
    const { sink } = createInMemoryAuditSink();
    const service = createConsentService({ store: createInMemoryConsentStore(), auditSink: sink });
    const subject = createFakeSubject({ id: "user-42", permissions: ["consent:self:set"] });

    const action = createSelfConsentAction({
      action: "consent:self:set",
      service,
      deps: { getCurrentUser: async () => subject, auditSink: sink },
    });

    const result = await action({ purpose: "marketing_email", channel: "email", status: "granted" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.subjectId).toBe("user-42");
      expect(result.data.source).toBe("self_service");
    }
    await expect(service.isGranted("user-42", "marketing_email", "email")).resolves.toBe(true);
  });
});

describe("createAdminConsentAction()", () => {
  beforeEach(() => {
    resetPolicyRegistry();
  });

  it("requiere MFA fresco por defecto", async () => {
    const { sink } = createInMemoryAuditSink();
    const service = createConsentService({ store: createInMemoryConsentStore(), auditSink: sink });
    const subjectSinMfaFresco = createFakeSubject({
      permissions: ["consent:admin:set"],
      aal: "aal1",
      aalAuthenticatedAt: null,
    });

    const action = createAdminConsentAction({
      action: "consent:admin:set",
      service,
      deps: { getCurrentUser: async () => subjectSinMfaFresco, auditSink: sink },
    });

    const result = await action({
      subjectId: "00000000-0000-0000-0000-0000000000aa",
      purpose: "marketing_email",
      channel: "email",
      status: "revoked",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("MFA_REQUIRED");
  });

  it("con MFA fresco y permiso, cambia el consentimiento del subjectId indicado (no el del actor)", async () => {
    const { sink } = createInMemoryAuditSink();
    const service = createConsentService({ store: createInMemoryConsentStore(), auditSink: sink });
    const operador = createFakeSubject({
      id: "operator-1",
      permissions: ["consent:admin:set"],
      aal: "aal2",
      aalAuthenticatedAt: new Date().toISOString(),
    });

    const action = createAdminConsentAction({
      action: "consent:admin:set",
      service,
      deps: { getCurrentUser: async () => operador, auditSink: sink },
    });

    const result = await action({
      subjectId: "00000000-0000-0000-0000-0000000000aa",
      purpose: "marketing_sms",
      channel: "sms",
      status: "revoked",
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.subjectId).toBe("00000000-0000-0000-0000-0000000000aa");
      expect(result.data.source).toBe("admin");
    }
  });
});
