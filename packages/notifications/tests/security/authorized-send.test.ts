import { describe, expect, it, vi, beforeEach } from "vitest";

// `authedAction()` (de @modulos/security-core) usa next/headers (origin check) y
// next/navigation (unstable_rethrow) a nivel de módulo. Se mockean acá con el
// mismo patrón que usa la propia test suite de security-core, para poder
// testear `createAuthorizedSendAction()` sin un runtime de Next.js real.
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

import { z } from "zod";
import { createFakeSubject, createInMemoryAuditSink, resetPolicyRegistry } from "@modulos/security-core/testing";

import { createAuthorizedSendAction } from "../../src/security/authorized-send.js";
import { createNotificationService } from "../../src/core/notification-service.js";
import { registerTemplate, resetTemplateRegistry } from "../../src/templates/registry.js";
import { createFakeAdapter } from "../fixtures/fake-adapter.js";

describe("createAuthorizedSendAction()", () => {
  beforeEach(() => {
    resetTemplateRegistry();
    resetPolicyRegistry();
  });

  it("devuelve FORBIDDEN (Result de security-core) si el subject no tiene el permiso de la acción", async () => {
    registerTemplate({
      id: "reenvio-recibo",
      channel: "email",
      schema: z.strictObject({ monto: z.number() }),
      render: (data) => ({ subject: "Recibo", html: `<p>${data.monto}</p>` }),
    });
    const adapter = createFakeAdapter("email", { respuestas: [{ status: "sent", providerId: "p1" }] });
    const { sink } = createInMemoryAuditSink();
    const service = createNotificationService({ adapters: [adapter], auditSink: sink });

    const subjectSinPermiso = createFakeSubject({ permissions: [] });
    const action = createAuthorizedSendAction({
      action: "recibo:reenviar",
      plantillaId: "reenvio-recibo",
      datosSchema: z.strictObject({ monto: z.number() }),
      destinatarioSchema: z.strictObject({ email: z.string() }),
      service,
      deps: { getCurrentUser: async () => subjectSinPermiso, auditSink: sink },
    });

    const result = await action({ destinatario: { email: "a@example.com" }, datos: { monto: 100 } });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("FORBIDDEN");
    expect(adapter.llamadas).toHaveLength(0);
  });

  it("con permiso, llama a service.enviar() y devuelve ok con el EnviarOutput", async () => {
    registerTemplate({
      id: "reenvio-recibo-2",
      channel: "email",
      schema: z.strictObject({ monto: z.number() }),
      render: (data) => ({ subject: "Recibo", html: `<p>${data.monto}</p>` }),
    });
    const adapter = createFakeAdapter("email", { respuestas: [{ status: "sent", providerId: "p-ok" }] });
    const { sink } = createInMemoryAuditSink();
    const service = createNotificationService({ adapters: [adapter], auditSink: sink });

    const subject = createFakeSubject({ id: "user-42", permissions: ["recibo:reenviar"] });
    const action = createAuthorizedSendAction({
      action: "recibo:reenviar",
      plantillaId: "reenvio-recibo-2",
      datosSchema: z.strictObject({ monto: z.number() }),
      destinatarioSchema: z.strictObject({ email: z.string() }),
      service,
      deps: { getCurrentUser: async () => subject, auditSink: sink },
    });

    const result = await action({ destinatario: { email: "a@example.com" }, datos: { monto: 250 } });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.proveedorId).toBe("p-ok");
      expect(result.data.plantillaId).toBe("reenvio-recibo-2");
    }
    expect(adapter.llamadas).toHaveLength(1);
  });

  it("mapea TEMPLATE_NOT_FOUND (propio) a NOT_FOUND (ErrorCode de security-core)", async () => {
    const adapter = createFakeAdapter("email", { respuestas: [] });
    const { sink } = createInMemoryAuditSink();
    const service = createNotificationService({ adapters: [adapter], auditSink: sink });

    const subject = createFakeSubject({ permissions: ["recibo:reenviar"] });
    const action = createAuthorizedSendAction({
      action: "recibo:reenviar",
      plantillaId: "plantilla-inexistente",
      datosSchema: z.strictObject({}),
      destinatarioSchema: z.strictObject({ email: z.string() }),
      service,
      deps: { getCurrentUser: async () => subject, auditSink: sink },
    });

    const result = await action({ destinatario: { email: "a@example.com" }, datos: {} });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("NOT_FOUND");
  });

  it("rechaza (VALIDATION_ERROR) un input con campos no declarados (mass-assignment)", async () => {
    registerTemplate({
      id: "reenvio-recibo-3",
      channel: "email",
      schema: z.strictObject({}),
      render: () => ({ subject: "s", html: "h" }),
    });
    const adapter = createFakeAdapter("email", { respuestas: [{ status: "sent", providerId: "p1" }] });
    const { sink } = createInMemoryAuditSink();
    const service = createNotificationService({ adapters: [adapter], auditSink: sink });

    const subject = createFakeSubject({ permissions: ["recibo:reenviar"] });
    const action = createAuthorizedSendAction({
      action: "recibo:reenviar",
      plantillaId: "reenvio-recibo-3",
      datosSchema: z.strictObject({}),
      destinatarioSchema: z.strictObject({ email: z.string() }),
      service,
      deps: { getCurrentUser: async () => subject, auditSink: sink },
    });

    const result = await action({
      destinatario: { email: "a@example.com" },
      datos: {},
      campoNoDeclarado: "inyeccion",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("VALIDATION_ERROR");
    expect(adapter.llamadas).toHaveLength(0);
  });
});
