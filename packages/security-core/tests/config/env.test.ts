import { describe, it, expect } from "vitest";
import { z } from "zod";
import { coreEnvSchema, parseEnv } from "../../src/config/env.js";

describe("parseEnv", () => {
  const validSource = {
    NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-role-key",
    NEXT_PUBLIC_SITE_URL: "https://app.example.com",
  };

  it("parsea correctamente cuando todas las variables requeridas están presentes", () => {
    const env = parseEnv(coreEnvSchema, validSource);
    expect(env.NEXT_PUBLIC_SUPABASE_URL).toBe("https://project.supabase.co");
  });

  it("ignora variables de entorno adicionales no declaradas en el schema", () => {
    const env = parseEnv(coreEnvSchema, { ...validSource, SOME_OTHER_VAR: "x" });
    expect(env.NEXT_PUBLIC_SUPABASE_URL).toBeDefined();
    expect((env as Record<string, unknown>).SOME_OTHER_VAR).toBeUndefined();
  });

  it("lanza fail-fast si falta una variable requerida", () => {
    const { SUPABASE_SERVICE_ROLE_KEY: _omitted, ...incomplete } = validSource;
    expect(() => parseEnv(coreEnvSchema, incomplete)).toThrow();
  });

  it("el mensaje de error nunca incluye valores, solo nombres de variables", () => {
    expect.assertions(2);
    try {
      parseEnv(coreEnvSchema, { ...validSource, NEXT_PUBLIC_SUPABASE_URL: "no-es-una-url" });
    } catch (e) {
      const message = (e as Error).message;
      expect(message).toContain("NEXT_PUBLIC_SUPABASE_URL");
      expect(message).not.toContain("no-es-una-url");
    }
  });

  it("es componible vía .extend() para variables específicas de la app consumidora", () => {
    const extended = coreEnvSchema.extend({ TURNSTILE_SITE_KEY: z.string().min(1) });
    const env = parseEnv(extended, { ...validSource, TURNSTILE_SITE_KEY: "abc" });
    expect(env.TURNSTILE_SITE_KEY).toBe("abc");
  });
});
