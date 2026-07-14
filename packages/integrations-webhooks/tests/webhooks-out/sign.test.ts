import { describe, expect, it } from "vitest";
import { signOutgoingPayload } from "../../src/webhooks-out/sign.js";
import { verifySignedHeader } from "../../src/crypto/hmac-signature.js";

describe("webhooks-out/sign", () => {
  it("produce un header que webhooks-in/verify (vía el mismo módulo hmac) acepta", () => {
    const secret = "shared-secret";
    const payload = JSON.stringify({ id: "evt_1", type: "invoice.created" });
    const now = 1_700_000_000;

    const header = signOutgoingPayload(payload, secret, now);
    const result = verifySignedHeader(payload, header, secret, 300, now);

    expect(result).toEqual({ ok: true });
  });
});
