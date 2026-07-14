import { describe, expect, it } from "vitest";
import { buildAuditMetadata, maskEmail, maskPhone } from "../../src/audit/audit-metadata.js";

describe("maskEmail()", () => {
  it("conserva la primera letra y el dominio completo", () => {
    expect(maskEmail("jane.doe@example.com")).toBe("j***@example.com");
  });

  it("devuelve '***' para un string sin '@'", () => {
    expect(maskEmail("no-es-un-email")).toBe("***");
  });
});

describe("maskPhone()", () => {
  it("deja visibles solo los últimos 2 dígitos", () => {
    expect(maskPhone("+54 9 11 1234-5678")).toBe("***78");
  });

  it("devuelve '**' si hay 2 o menos dígitos", () => {
    expect(maskPhone("+5")).toBe("**");
  });
});

describe("buildAuditMetadata()", () => {
  it("nunca incluye el email/telefono en texto plano, solo enmascarado", () => {
    const metadata = buildAuditMetadata({
      plantillaId: "bienvenida",
      canal: "email",
      estado: "enviado",
      intentos: 1,
      huboFallback: false,
      cadenaIntentada: ["bienvenida"],
      exito: true,
      destinatario: { email: "ana@example.com", telefono: "+541112345678" },
    });

    expect(JSON.stringify(metadata)).not.toContain("ana@example.com");
    expect(JSON.stringify(metadata)).not.toContain("+541112345678");
    expect(metadata.destinatario).toEqual({ email: "a***@example.com", telefono: "***78" });
  });

  it("nunca incluye 'datos' de la plantilla (no es parte del shape de entrada siquiera)", () => {
    const metadata = buildAuditMetadata({
      plantillaId: "bienvenida",
      canal: "email",
      estado: "enviado",
      intentos: 1,
      huboFallback: false,
      cadenaIntentada: ["bienvenida"],
      exito: true,
    });
    expect(metadata).not.toHaveProperty("datos");
  });

  it("agrega metadataExtra sin pisar los campos base", () => {
    const metadata = buildAuditMetadata({
      plantillaId: "bienvenida",
      canal: "email",
      estado: "enviado",
      intentos: 1,
      huboFallback: false,
      cadenaIntentada: ["bienvenida"],
      exito: true,
      metadataExtra: { origen: "cron-recordatorios" },
    });
    expect(metadata.origen).toBe("cron-recordatorios");
    expect(metadata.plantillaId).toBe("bienvenida");
  });

  it("un metadataExtra con una clave colisionante NUNCA pisa el campo base calculado (integridad del audit log)", () => {
    const metadata = buildAuditMetadata({
      plantillaId: "bienvenida",
      canal: "email",
      estado: "fallido",
      intentos: 0,
      huboFallback: false,
      cadenaIntentada: ["bienvenida"],
      exito: false,
      destinatario: { email: "ana@example.com" },
      // Un consumidor descuidado (o un `datos` de negocio reflejado sin
      // querer en `opts.metadata`) no debe poder falsear el resultado real
      // del envío ni desenmascarar el destinatario.
      metadataExtra: {
        estado: "enviado",
        exito: true,
        destinatario: { email: "ana@example.com" },
      },
    });

    expect(metadata.estado).toBe("fallido");
    expect(metadata.exito).toBe(false);
    expect(metadata.destinatario).toEqual({ email: "a***@example.com" });
  });

  it("preserva userId sin enmascarar (no es PII directamente identificable como email/telefono)", () => {
    const metadata = buildAuditMetadata({
      plantillaId: "bienvenida",
      canal: "email",
      estado: "enviado",
      intentos: 1,
      huboFallback: false,
      cadenaIntentada: ["bienvenida"],
      exito: true,
      destinatario: { userId: "user-123" },
    });
    expect(metadata.destinatario).toEqual({ userId: "user-123" });
  });
});
