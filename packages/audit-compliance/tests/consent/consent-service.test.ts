import { describe, expect, it } from "vitest";
import { createInMemoryConsentStore } from "../../src/consent/consent-store.js";
import { createConsentService } from "../../src/consent/consent-service.js";

function createSink() {
  const entries: unknown[] = [];
  return {
    entries,
    sink: async (entry: unknown) => {
      entries.push(entry);
    },
  };
}

describe("createConsentService()", () => {
  it("isGranted() devuelve false (deny-by-default) cuando nunca se registró consentimiento", async () => {
    const service = createConsentService({ store: createInMemoryConsentStore(), auditSink: createSink().sink });
    await expect(service.isGranted("user-1", "marketing_email", "email")).resolves.toBe(false);
  });

  it("setConsent() con status 'granted' hace que isGranted() devuelva true", async () => {
    const { sink } = createSink();
    const service = createConsentService({ store: createInMemoryConsentStore(), auditSink: sink });

    await service.setConsent({
      subjectId: "user-1",
      purpose: "marketing_email",
      channel: "email",
      status: "granted",
      source: "self_service",
    });

    await expect(service.isGranted("user-1", "marketing_email", "email")).resolves.toBe(true);
  });

  it("un revoke posterior a un grant hace que isGranted() vuelva a false (el ÚLTIMO registro manda)", async () => {
    const { sink } = createSink();
    const service = createConsentService({ store: createInMemoryConsentStore(), auditSink: sink });

    await service.setConsent({
      subjectId: "user-1",
      purpose: "marketing_email",
      channel: "email",
      status: "granted",
      source: "self_service",
    });
    await service.setConsent({
      subjectId: "user-1",
      purpose: "marketing_email",
      channel: "email",
      status: "revoked",
      source: "self_service",
    });

    await expect(service.isGranted("user-1", "marketing_email", "email")).resolves.toBe(false);
  });

  it("los consentimientos son independientes por (purpose, channel)", async () => {
    const { sink } = createSink();
    const service = createConsentService({ store: createInMemoryConsentStore(), auditSink: sink });

    await service.setConsent({
      subjectId: "user-1",
      purpose: "marketing_email",
      channel: "email",
      status: "granted",
      source: "self_service",
    });

    await expect(service.isGranted("user-1", "marketing_sms", "sms")).resolves.toBe(false);
    await expect(service.isGranted("user-1", "marketing_email", "sms")).resolves.toBe(false);
  });

  it("audita cada setConsent() con action 'consent.set' y metadata sin PII adicional", async () => {
    const { sink, entries } = createSink();
    const service = createConsentService({ store: createInMemoryConsentStore(), auditSink: sink });

    await service.setConsent({
      subjectId: "user-1",
      purpose: "marketing_email",
      channel: "email",
      status: "granted",
      source: "self_service",
      policyVersion: "v3",
      actorId: "user-1",
    });

    // La auditoría es fire-and-forget (no se espera dentro de setConsent);
    // damos un tick para que la promesa interna resuelva.
    await new Promise((r) => setTimeout(r, 0));

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      actorId: "user-1",
      action: "consent.set",
      targetId: "user-1",
      metadata: {
        purpose: "marketing_email",
        channel: "email",
        status: "granted",
        source: "self_service",
        policyVersion: "v3",
      },
    });
  });

  it("listConsents() devuelve todos los registros vigentes de un titular", async () => {
    const { sink } = createSink();
    const service = createConsentService({ store: createInMemoryConsentStore(), auditSink: sink });

    await service.setConsent({
      subjectId: "user-1",
      purpose: "marketing_email",
      channel: "email",
      status: "granted",
      source: "self_service",
    });
    await service.setConsent({
      subjectId: "user-1",
      purpose: "marketing_sms",
      channel: "sms",
      status: "revoked",
      source: "self_service",
    });
    await service.setConsent({
      subjectId: "user-2",
      purpose: "marketing_email",
      channel: "email",
      status: "granted",
      source: "self_service",
    });

    const consentsUser1 = await service.listConsents("user-1");
    expect(consentsUser1).toHaveLength(2);
    expect(consentsUser1.map((c) => c.purpose).sort()).toEqual(["marketing_email", "marketing_sms"]);
  });

  it("un fallo del auditSink nunca hace fallar setConsent() (el registro ya quedó persistido)", async () => {
    const store = createInMemoryConsentStore();
    const failingSink = async () => {
      throw new Error("sink caído");
    };
    const service = createConsentService({ store, auditSink: failingSink });

    const record = await service.setConsent({
      subjectId: "user-1",
      purpose: "marketing_email",
      channel: "email",
      status: "granted",
      source: "self_service",
    });

    expect(record.status).toBe("granted");
    await expect(service.isGranted("user-1", "marketing_email", "email")).resolves.toBe(true);
  });
});
