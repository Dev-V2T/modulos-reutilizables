import { describe, expect, it, vi } from "vitest";
import { createResendEmailAdapter } from "../../src/adapters/resend-email-adapter.js";
import { NotificationSendError } from "../../src/adapters/types.js";

function fakeResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

describe("createResendEmailAdapter()", () => {
  const contentEmail = { subject: "Hola", html: "<p>Hola</p>" };

  it("envía correctamente y devuelve el providerId de la respuesta", async () => {
    const fetchFn = vi.fn(async () => fakeResponse(200, { id: "email_123" }));
    const adapter = createResendEmailAdapter({ apiKey: "re_test", from: "a@acme.com", fetchFn });

    const result = await adapter.send({
      destinatario: { email: "ana@example.com" },
      content: contentEmail,
    });

    expect(result).toEqual({ status: "sent", providerId: "email_123" });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, requestInit] = fetchFn.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    expect(requestInit.headers).toMatchObject({ Authorization: "Bearer re_test" });
    expect(JSON.parse(requestInit.body as string)).toMatchObject({
      from: "a@acme.com",
      to: ["ana@example.com"],
      subject: "Hola",
      html: "<p>Hola</p>",
    });
  });

  it("incluye el header Idempotency-Key cuando se provee", async () => {
    const fetchFn = vi.fn(async () => fakeResponse(200, { id: "email_1" }));
    const adapter = createResendEmailAdapter({ apiKey: "re_test", from: "a@acme.com", fetchFn });

    await adapter.send({
      destinatario: { email: "ana@example.com" },
      content: contentEmail,
      idempotencyKey: "welcome-user/123",
    });

    const [, requestInit] = fetchFn.mock.calls[0] as [string, RequestInit];
    expect(requestInit.headers).toMatchObject({ "Idempotency-Key": "welcome-user/123" });
  });

  it("lanza NotificationSendError NO retryable si falta destinatario.email", async () => {
    const adapter = createResendEmailAdapter({ apiKey: "re_test", from: "a@acme.com", fetchFn: vi.fn() });

    await expect(adapter.send({ destinatario: {}, content: contentEmail })).rejects.toMatchObject({
      retryable: false,
    });
  });

  it("lanza NotificationSendError NO retryable si el contenido no tiene forma de email", async () => {
    const adapter = createResendEmailAdapter({ apiKey: "re_test", from: "a@acme.com", fetchFn: vi.fn() });

    await expect(
      adapter.send({ destinatario: { email: "a@example.com" }, content: { text: "solo sms" } })
    ).rejects.toMatchObject({ retryable: false });
  });

  it("lanza NotificationSendError retryable=true ante un 429", async () => {
    const fetchFn = vi.fn(async () => fakeResponse(429, { message: "rate limited" }));
    const adapter = createResendEmailAdapter({ apiKey: "re_test", from: "a@acme.com", fetchFn });

    await expect(
      adapter.send({ destinatario: { email: "a@example.com" }, content: contentEmail })
    ).rejects.toMatchObject({ retryable: true });
  });

  it("lanza NotificationSendError retryable=true ante un 500", async () => {
    const fetchFn = vi.fn(async () => fakeResponse(500, { message: "internal" }));
    const adapter = createResendEmailAdapter({ apiKey: "re_test", from: "a@acme.com", fetchFn });

    await expect(
      adapter.send({ destinatario: { email: "a@example.com" }, content: contentEmail })
    ).rejects.toMatchObject({ retryable: true });
  });

  it("lanza NotificationSendError retryable=false ante un 400/422 (no reintentar validación)", async () => {
    const fetchFn = vi.fn(async () => fakeResponse(422, { message: "invalid payload" }));
    const adapter = createResendEmailAdapter({ apiKey: "re_test", from: "a@acme.com", fetchFn });

    await expect(
      adapter.send({ destinatario: { email: "a@example.com" }, content: contentEmail })
    ).rejects.toMatchObject({ retryable: false });
  });

  it("lanza NotificationSendError retryable=true ante una falla de red (fetch rechaza)", async () => {
    const fetchFn = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const adapter = createResendEmailAdapter({ apiKey: "re_test", from: "a@acme.com", fetchFn });

    await expect(
      adapter.send({ destinatario: { email: "a@example.com" }, content: contentEmail })
    ).rejects.toMatchObject({ retryable: true });
  });

  it("el error resultante es instancia de NotificationSendError con channel 'email'", async () => {
    const fetchFn = vi.fn(async () => fakeResponse(500, {}));
    const adapter = createResendEmailAdapter({ apiKey: "re_test", from: "a@acme.com", fetchFn });

    try {
      await adapter.send({ destinatario: { email: "a@example.com" }, content: contentEmail });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(NotificationSendError);
      expect((e as NotificationSendError).channel).toBe("email");
    }
  });
});
