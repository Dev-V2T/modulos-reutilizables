import { describe, expect, it } from "vitest";
import { buildSignedHeader, verifySignedHeader } from "../../src/crypto/hmac-signature.js";

describe("hmac-signature", () => {
  const secret = "test-secret";
  const payload = JSON.stringify({ hello: "world" });

  it("acepta una firma válida dentro de la ventana de tolerancia", () => {
    const now = 1_700_000_000;
    const header = buildSignedHeader(payload, secret, now);
    const result = verifySignedHeader(payload, header, secret, 300, now);
    expect(result).toEqual({ ok: true });
  });

  it("rechaza un payload alterado (firma no coincide)", () => {
    const now = 1_700_000_000;
    const header = buildSignedHeader(payload, secret, now);
    const tampered = JSON.stringify({ hello: "world!!" });
    const result = verifySignedHeader(tampered, header, secret, 300, now);
    expect(result).toEqual({ ok: false, reason: "INVALID_SIGNATURE" });
  });

  it("rechaza un secreto incorrecto", () => {
    const now = 1_700_000_000;
    const header = buildSignedHeader(payload, secret, now);
    const result = verifySignedHeader(payload, header, "otro-secreto", 300, now);
    expect(result).toEqual({ ok: false, reason: "INVALID_SIGNATURE" });
  });

  it("rechaza un timestamp fuera de la ventana de tolerancia (replay)", () => {
    const signedAt = 1_700_000_000;
    const header = buildSignedHeader(payload, secret, signedAt);
    const muchLater = signedAt + 301;
    const result = verifySignedHeader(payload, header, secret, 300, muchLater);
    expect(result).toEqual({ ok: false, reason: "TIMESTAMP_OUT_OF_TOLERANCE" });
  });

  it("rechaza un header malformado", () => {
    const result = verifySignedHeader(payload, "not-a-valid-header", secret);
    expect(result).toEqual({ ok: false, reason: "MALFORMED_HEADER" });
  });
});
