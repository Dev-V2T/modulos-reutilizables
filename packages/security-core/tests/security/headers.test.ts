import { describe, it, expect } from "vitest";
import { buildContentSecurityPolicy, securityHeaders } from "../../src/security/headers.js";

describe("buildContentSecurityPolicy", () => {
  it("incluye el nonce en script-src y strict-dynamic, sin unsafe-inline en script-src", () => {
    const csp = buildContentSecurityPolicy("abc123");
    expect(csp).toContain("'nonce-abc123'");
    expect(csp).toContain("'strict-dynamic'");
    expect(csp).not.toContain("script-src 'unsafe-inline'");
  });

  it("agrega los orígenes adicionales a connect-src", () => {
    const csp = buildContentSecurityPolicy("abc123", ["https://project.supabase.co"]);
    expect(csp).toContain("connect-src 'self' https://project.supabase.co");
  });

  it("incluye frame-ancestors 'none' y object-src 'none'", () => {
    const csp = buildContentSecurityPolicy("abc123");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
  });

  it("connect-src es solo 'self' si no se pasan orígenes adicionales", () => {
    const csp = buildContentSecurityPolicy("abc123");
    expect(csp).toContain("connect-src 'self'");
  });
});

describe("securityHeaders", () => {
  it("incluye HSTS por defecto", () => {
    const headers = securityHeaders();
    expect(headers.some((h) => h.key === "Strict-Transport-Security")).toBe(true);
  });

  it("permite omitir HSTS explícitamente", () => {
    const headers = securityHeaders({ includeHsts: false });
    expect(headers.some((h) => h.key === "Strict-Transport-Security")).toBe(false);
  });

  it("incluye X-Frame-Options DENY y X-Content-Type-Options nosniff", () => {
    const headers = securityHeaders();
    expect(headers.find((h) => h.key === "X-Frame-Options")?.value).toBe("DENY");
    expect(headers.find((h) => h.key === "X-Content-Type-Options")?.value).toBe("nosniff");
  });

  it("incluye Permissions-Policy restrictiva", () => {
    const headers = securityHeaders();
    const pp = headers.find((h) => h.key === "Permissions-Policy");
    expect(pp?.value).toContain("camera=()");
    expect(pp?.value).toContain("microphone=()");
  });
});
