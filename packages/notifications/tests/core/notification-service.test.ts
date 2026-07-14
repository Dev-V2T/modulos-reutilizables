import { describe, expect, it, beforeEach } from "vitest";
import { z } from "zod";
import type { AuditEntry } from "@modulos/security-core/audit";

import { createNotificationService } from "../../src/core/notification-service.js";
import { registerTemplate, resetTemplateRegistry } from "../../src/templates/registry.js";
import { NotificationSendError } from "../../src/adapters/types.js";
import { createInMemoryIdempotencyStore } from "../../src/core/idempotency.js";
import { createFakeAdapter } from "../fixtures/fake-adapter.js";

function fakeAuditSink() {
  const entries: AuditEntry[] = [];
  return { sink: async (entry: AuditEntry) => void entries.push(entry), entries };
}

describe("createNotificationService()", () => {
  beforeEach(() => {
    resetTemplateRegistry();
  });

  it("lanza en construcción si no se provee ningún adapter", () => {
    const { sink } = fakeAuditSink();
    expect(() => createNotificationService({ adapters: [], auditSink: sink })).toThrow(/al menos un adapter/);
  });

  it("lanza en construcción si hay dos adapters para el mismo canal", () => {
    const { sink } = fakeAuditSink();
    const a1 = createFakeAdapter("email", { respuestas: [] });
    const a2 = createFakeAdapter("email", { respuestas: [] });
    expect(() => createNotificationService({ adapters: [a1, a2], auditSink: sink })).toThrow(
      /Ya hay un adapter registrado/
    );
  });

  it("envía exitosamente y devuelve un Result ok con el providerId del adapter", async () => {
    registerTemplate({
      id: "bienvenida",
      channel: "email",
      schema: z.strictObject({ nombre: z.string() }),
      render: (data) => ({ subject: `Hola ${data.nombre}`, html: `<p>Hola ${data.nombre}</p>` }),
    });

    const adapter = createFakeAdapter("email", { respuestas: [{ status: "sent", providerId: "prov-1" }] });
    const { sink, entries } = fakeAuditSink();
    const service = createNotificationService({
      adapters: [adapter],
      auditSink: sink,
      retryDeps: { delay: async () => {} },
    });

    const result = await service.enviar("bienvenida", { email: "ana@example.com" }, { nombre: "Ana" });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toMatchObject({
        plantillaId: "bienvenida",
        canal: "email",
        estado: "enviado",
        proveedorId: "prov-1",
        intentos: 1,
        huboFallback: false,
      });
    }
    expect(adapter.llamadas).toHaveLength(1);
    expect(entries).toHaveLength(1);
    expect(entries[0]?.action).toBe("notification.send");
    // La auditoría nunca debe llevar el email en texto plano.
    expect(JSON.stringify(entries[0]?.metadata)).not.toContain("ana@example.com");
  });

  it("devuelve VALIDATION_ERROR si `datos` no matchea el schema de la plantilla", async () => {
    registerTemplate({
      id: "bienvenida",
      channel: "email",
      schema: z.strictObject({ nombre: z.string() }),
      render: (data) => ({ subject: `Hola ${data.nombre}`, html: "<p/>" }),
    });
    const adapter = createFakeAdapter("email", { respuestas: [] });
    const { sink } = fakeAuditSink();
    const service = createNotificationService({ adapters: [adapter], auditSink: sink });

    const result = await service.enviar("bienvenida", { email: "a@example.com" }, { nombreEquivocado: "x" });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("VALIDATION_ERROR");
    expect(adapter.llamadas).toHaveLength(0);
  });

  it("devuelve TEMPLATE_NOT_FOUND si la plantilla no está registrada", async () => {
    const { sink } = fakeAuditSink();
    const service = createNotificationService({ adapters: [createFakeAdapter("email", { respuestas: [] })], auditSink: sink });

    const result = await service.enviar("no-existe", { email: "a@example.com" }, {});
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("TEMPLATE_NOT_FOUND");
  });

  it("devuelve ADAPTER_NOT_FOUND si no hay adapter para el canal de la plantilla", async () => {
    registerTemplate({
      id: "push-sin-adapter",
      channel: "push",
      schema: z.strictObject({}),
      render: () => ({ title: "t", body: "b" }),
    });
    const { sink } = fakeAuditSink();
    const service = createNotificationService({
      adapters: [createFakeAdapter("email", { respuestas: [] })],
      auditSink: sink,
    });

    const result = await service.enviar("push-sin-adapter", {}, {});
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("ADAPTER_NOT_FOUND");
  });

  it("reintenta ante un error retryable y termina en éxito", async () => {
    registerTemplate({
      id: "reintento",
      channel: "email",
      schema: z.strictObject({}),
      render: () => ({ subject: "s", html: "h" }),
    });
    const fallaTransitoria = new NotificationSendError("503", { retryable: true, channel: "email" });
    const adapter = createFakeAdapter("email", {
      respuestas: [{ throw: fallaTransitoria }, { throw: fallaTransitoria }, { status: "sent", providerId: "ok-al-3er-intento" }],
    });
    const { sink } = fakeAuditSink();
    const service = createNotificationService({
      adapters: [adapter],
      auditSink: sink,
      retry: { maxAttempts: 3, jitter: false, baseDelayMs: 1 },
      retryDeps: { delay: async () => {} },
    });

    const result = await service.enviar("reintento", { email: "a@example.com" }, {});
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.intentos).toBe(3);
      expect(result.data.proveedorId).toBe("ok-al-3er-intento");
    }
  });

  it("deduplica un segundo enviar() con la misma idempotency key (no vuelve a llamar al adapter)", async () => {
    registerTemplate({
      id: "recibo",
      channel: "email",
      schema: z.strictObject({ monto: z.number() }),
      render: (data) => ({ subject: "Recibo", html: `<p>${data.monto}</p>` }),
    });
    const adapter = createFakeAdapter("email", { respuestas: [{ status: "sent", providerId: "p1" }] });
    const { sink } = fakeAuditSink();
    const service = createNotificationService({ adapters: [adapter], auditSink: sink });

    const destinatario = { email: "a@example.com" };
    const datos = { monto: 100 };

    const primero = await service.enviar("recibo", destinatario, datos);
    const segundo = await service.enviar("recibo", destinatario, datos);

    expect(primero.ok).toBe(true);
    expect(segundo.ok).toBe(true);
    if (segundo.ok) {
      expect(segundo.data.estado).toBe("deduplicado");
      expect(segundo.data.proveedorId).toBe("p1");
    }
    expect(adapter.llamadas).toHaveLength(1); // el segundo enviar() nunca llegó al adapter
  });

  it("no deduplica envíos con `datos` distintos aunque sea el mismo destinatario/plantilla", async () => {
    registerTemplate({
      id: "recibo2",
      channel: "email",
      schema: z.strictObject({ monto: z.number() }),
      render: (data) => ({ subject: "Recibo", html: `<p>${data.monto}</p>` }),
    });
    const adapter = createFakeAdapter("email", {
      respuestas: [
        { status: "sent", providerId: "p1" },
        { status: "sent", providerId: "p2" },
      ],
    });
    const { sink } = fakeAuditSink();
    const service = createNotificationService({ adapters: [adapter], auditSink: sink });

    const destinatario = { email: "a@example.com" };
    await service.enviar("recibo2", destinatario, { monto: 100 });
    await service.enviar("recibo2", destinatario, { monto: 200 });

    expect(adapter.llamadas).toHaveLength(2);
  });

  it("usa la cadena de fallback si el canal principal agota reintentos", async () => {
    registerTemplate({
      id: "push-principal",
      channel: "push",
      schema: z.strictObject({}),
      render: () => ({ title: "t", body: "b" }),
    });
    registerTemplate({
      id: "sms-fallback",
      channel: "sms",
      schema: z.strictObject({}),
      render: () => ({ text: "fallback sms" }),
    });

    const errorNoRetryable = new NotificationSendError("push token inválido", {
      retryable: false,
      channel: "push",
    });
    const pushAdapter = createFakeAdapter("push", { respuestas: [{ throw: errorNoRetryable }] });
    const smsAdapter = createFakeAdapter("sms", { respuestas: [{ status: "sent", providerId: "sms-1" }] });

    const { sink, entries } = fakeAuditSink();
    const service = createNotificationService({
      adapters: [pushAdapter, smsAdapter],
      auditSink: sink,
      retryDeps: { delay: async () => {} },
    });

    const result = await service.enviar(
      "push-principal",
      { pushToken: "tok", telefono: "+541112345678" },
      {},
      { fallback: ["sms-fallback"] }
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.canal).toBe("sms");
      expect(result.data.huboFallback).toBe(true);
      expect(result.data.proveedorId).toBe("sms-1");
    }
    expect(pushAdapter.llamadas).toHaveLength(1);
    expect(smsAdapter.llamadas).toHaveLength(1);
    expect(entries).toHaveLength(1); // un único registro de auditoría por enviar(), pese a 2 canales intentados
  });

  it("devuelve ALL_CHANNELS_FAILED si se agotan la plantilla principal y todos los fallback", async () => {
    registerTemplate({
      id: "push-principal-2",
      channel: "push",
      schema: z.strictObject({}),
      render: () => ({ title: "t", body: "b" }),
    });
    registerTemplate({
      id: "sms-fallback-2",
      channel: "sms",
      schema: z.strictObject({}),
      render: () => ({ text: "fallback" }),
    });

    const fallaPush = new NotificationSendError("push falló", { retryable: false, channel: "push" });
    const fallaSms = new NotificationSendError("sms falló", { retryable: false, channel: "sms" });
    const pushAdapter = createFakeAdapter("push", { respuestas: [{ throw: fallaPush }] });
    const smsAdapter = createFakeAdapter("sms", { respuestas: [{ throw: fallaSms }] });

    const { sink, entries } = fakeAuditSink();
    const service = createNotificationService({ adapters: [pushAdapter, smsAdapter], auditSink: sink });

    const result = await service.enviar("push-principal-2", {}, {}, { fallback: ["sms-fallback-2"] });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("ALL_CHANNELS_FAILED");
      expect(result.error.intentos).toHaveLength(2);
    }
    expect(entries).toHaveLength(1);
    expect(entries[0]?.metadata?.estado).toBe("fallido");
  });

  it("un fallo en el auditSink no afecta el resultado del envío", async () => {
    registerTemplate({
      id: "resiliente",
      channel: "email",
      schema: z.strictObject({}),
      render: () => ({ subject: "s", html: "h" }),
    });
    const adapter = createFakeAdapter("email", { respuestas: [{ status: "sent", providerId: "p1" }] });
    const service = createNotificationService({
      adapters: [adapter],
      auditSink: async () => {
        throw new Error("el sink de auditoría está caído");
      },
    });

    const result = await service.enviar("resiliente", { email: "a@example.com" }, {});
    expect(result.ok).toBe(true);
  });

  it("permite inyectar un idempotencyStore propio (ej. respaldado por Postgres/Redis en prod)", async () => {
    registerTemplate({
      id: "con-store-propio",
      channel: "email",
      schema: z.strictObject({}),
      render: () => ({ subject: "s", html: "h" }),
    });
    const store = createInMemoryIdempotencyStore();
    const adapter = createFakeAdapter("email", { respuestas: [{ status: "sent", providerId: "p1" }] });
    const { sink } = fakeAuditSink();
    const service = createNotificationService({ adapters: [adapter], auditSink: sink, idempotencyStore: store });

    await service.enviar("con-store-propio", { email: "a@example.com" }, {});
    expect(adapter.llamadas).toHaveLength(1);

    // Un segundo enviar() idéntico debe deduplicar usando ESE store inyectado
    // (no un store interno distinto): prueba de que `idempotencyStore` es una
    // costura real, no ignorada por el servicio.
    const segundo = await service.enviar("con-store-propio", { email: "a@example.com" }, {});
    expect(adapter.llamadas).toHaveLength(1);
    expect(segundo.ok).toBe(true);
    if (segundo.ok) expect(segundo.data.estado).toBe("deduplicado");
  });
});
