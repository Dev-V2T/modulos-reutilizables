import { describe, it, expect } from "vitest";
import { createSafeNextPath } from "../../src/auth/redirects.js";

describe("createSafeNextPath", () => {
  const safeNextPath = createSafeNextPath({
    allowedExact: ["/dashboard"],
    allowedPrefixes: ["/facturas"],
    defaultPath: "/",
  });

  it("permite una ruta exacta permitida", () => {
    expect(safeNextPath("/dashboard")).toBe("/dashboard");
  });

  it("permite una ruta bajo un prefijo permitido", () => {
    expect(safeNextPath("/facturas/123")).toBe("/facturas/123");
  });

  it("permite el prefijo exacto sin sufijo", () => {
    expect(safeNextPath("/facturas")).toBe("/facturas");
  });

  it("rechaza una ruta no listada, devolviendo el default", () => {
    expect(safeNextPath("/admin/secreto")).toBe("/");
  });

  it("rechaza URLs absolutas (esquema externo)", () => {
    expect(safeNextPath("https://evil.com")).toBe("/");
  });

  it("rechaza protocol-relative URLs (//evil.com)", () => {
    expect(safeNextPath("//evil.com")).toBe("/");
  });

  it("rechaza rutas con backslash inicial", () => {
    expect(safeNextPath("/\\evil.com")).toBe("/");
  });

  it("devuelve el default si el input no es un string", () => {
    expect(safeNextPath(undefined)).toBe("/");
    expect(safeNextPath(123)).toBe("/");
    expect(safeNextPath(null)).toBe("/");
  });

  it("rechaza un esquema disfrazado en el primer segmento", () => {
    expect(safeNextPath("/javascript:alert(1)")).toBe("/");
  });

  it("rechaza un string vacío", () => {
    expect(safeNextPath("")).toBe("/");
  });
});
