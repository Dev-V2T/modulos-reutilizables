import { describe, it, expect } from "vitest";
import {
  generateInvitationToken,
  hashInvitationToken,
  verifyInvitationToken,
  computeExpiresAt,
  isInvitationExpired,
  DEFAULT_INVITATION_TTL_MS,
} from "../../src/invitations/token.js";

describe("generateInvitationToken", () => {
  it("genera tokens distintos en cada llamada", () => {
    const a = generateInvitationToken();
    const b = generateInvitationToken();
    expect(a).not.toEqual(b);
    expect(a.length).toBeGreaterThan(20);
  });
});

describe("hashInvitationToken / verifyInvitationToken", () => {
  it("el mismo token verifica contra su propio hash", () => {
    const token = generateInvitationToken();
    const hash = hashInvitationToken(token);
    expect(verifyInvitationToken(token, hash)).toBe(true);
  });

  it("un token distinto no verifica", () => {
    const hash = hashInvitationToken(generateInvitationToken());
    expect(verifyInvitationToken(generateInvitationToken(), hash)).toBe(false);
  });

  it("nunca lanza ante un hash corrupto/con formato inválido", () => {
    expect(verifyInvitationToken("cualquier-token", "no-es-hex-valido!!")).toBe(false);
  });
});

describe("computeExpiresAt / isInvitationExpired", () => {
  it("por defecto expira a los 7 días", () => {
    const now = new Date("2026-01-01T00:00:00.000Z");
    const expiresAt = computeExpiresAt(now);
    expect(new Date(expiresAt).getTime() - now.getTime()).toBe(DEFAULT_INVITATION_TTL_MS);
  });

  it("isInvitationExpired es false antes del vencimiento", () => {
    const now = new Date("2026-01-01T00:00:00.000Z");
    const expiresAt = computeExpiresAt(now);
    expect(isInvitationExpired(expiresAt, now)).toBe(false);
  });

  it("isInvitationExpired es true después del vencimiento", () => {
    const now = new Date("2026-01-01T00:00:00.000Z");
    const expiresAt = computeExpiresAt(now, 1000);
    expect(isInvitationExpired(expiresAt, new Date(now.getTime() + 2000))).toBe(true);
  });

  it("una fecha corrupta se trata como expirada (deny-by-default)", () => {
    expect(isInvitationExpired("no-es-una-fecha")).toBe(true);
  });
});
