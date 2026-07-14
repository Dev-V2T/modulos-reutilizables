import { describe, expect, it } from "vitest";
import { buildSignedHeader } from "../../src/crypto/hmac-signature.js";
import { verifyIncomingWebhook } from "../../src/webhooks-in/verify.js";

describe("webhooks-in/verify", () => {
  const source = { secret: "shared-secret", toleranceSeconds: 300 };
  const rawBody = JSON.stringify({ id: "evt_1", type: "contact.created" });

  it("acepta una entrega firmada correctamente", () => {
    const now = 1_700_000_000;
    const header = buildSignedHeader(rawBody, source.secret, now);
    expect(verifyIncomingWebhook(rawBody, header, source, now)).toEqual({ ok: true });
  });

  it("rechaza cuando falta el header de firma", () => {
    expect(verifyIncomingWebhook(rawBody, null, source)).toEqual({
      ok: false,
      reason: "MALFORMED_HEADER",
    });
  });

  it("rechaza una firma calculada con otro secreto", () => {
    const now = 1_700_000_000;
    const header = buildSignedHeader(rawBody, "otro-secreto", now);
    expect(verifyIncomingWebhook(rawBody, header, source, now)).toEqual({
      ok: false,
      reason: "INVALID_SIGNATURE",
    });
  });
});
