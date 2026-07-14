import { describe, it, expect } from "vitest";
import {
  emailSchema,
  passwordSchema,
  credentialsSchema,
  signUpCredentialsSchema,
  totpCodeSchema,
} from "../../src/auth/schemas.js";

describe("auth schemas", () => {
  it("emailSchema acepta un email válido", () => {
    expect(emailSchema.safeParse("user@example.com").success).toBe(true);
  });

  it("emailSchema rechaza un string sin @", () => {
    expect(emailSchema.safeParse("no-es-email").success).toBe(false);
  });

  it("passwordSchema exige mínimo de caracteres y complejidad", () => {
    expect(passwordSchema.safeParse("corta1A").success).toBe(false);
    expect(passwordSchema.safeParse("todaminuscula123").success).toBe(false);
    expect(passwordSchema.safeParse("ContraseñaSegura123").success).toBe(true);
  });

  it("credentialsSchema rechaza campos extra (mass-assignment)", () => {
    const result = credentialsSchema.safeParse({
      email: "user@example.com",
      password: "algo",
      isAdmin: true,
    });
    expect(result.success).toBe(false);
  });

  it("credentialsSchema acepta el shape exacto", () => {
    const result = credentialsSchema.safeParse({ email: "user@example.com", password: "algo" });
    expect(result.success).toBe(true);
  });

  it("signUpCredentialsSchema rechaza una contraseña débil (usada por signUp, ZT-004)", () => {
    const result = signUpCredentialsSchema.safeParse({ email: "user@example.com", password: "a" });
    expect(result.success).toBe(false);
  });

  it("signUpCredentialsSchema acepta una contraseña que cumple la política", () => {
    const result = signUpCredentialsSchema.safeParse({
      email: "user@example.com",
      password: "ContraseñaSegura123",
    });
    expect(result.success).toBe(true);
  });

  it("signUpCredentialsSchema rechaza campos extra (mass-assignment)", () => {
    const result = signUpCredentialsSchema.safeParse({
      email: "user@example.com",
      password: "ContraseñaSegura123",
      isAdmin: true,
    });
    expect(result.success).toBe(false);
  });

  it("totpCodeSchema exige exactamente 6 dígitos", () => {
    expect(totpCodeSchema.safeParse("123456").success).toBe(true);
    expect(totpCodeSchema.safeParse("12345").success).toBe(false);
    expect(totpCodeSchema.safeParse("abcdef").success).toBe(false);
    expect(totpCodeSchema.safeParse("1234567").success).toBe(false);
  });
});
