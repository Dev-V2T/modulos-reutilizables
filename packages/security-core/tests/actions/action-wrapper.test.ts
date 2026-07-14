import { describe, it, expect, vi, beforeEach } from "vitest";

// authedAction() usa next/headers (origin check) y next/navigation
// (unstable_rethrow) internamente. Se mockean acá para poder testear la
// lógica del wrapper sin un runtime de Next.js real — esto es
// independiente de las dependencias inyectables (deps.getCurrentUser /
// deps.auditSink), que son las costuras documentadas en el diseño.
vi.mock("next/headers", () => ({
  headers: async () =>
    new Map<string, string>([
      ["origin", "https://app.example.com"],
      ["host", "app.example.com"],
    ]),
}));

vi.mock("next/navigation", () => ({
  unstable_rethrow: (e: unknown) => {
    if (e instanceof Error && e.message === "__NEXT_REDIRECT__") {
      throw e;
    }
  },
}));

import { z } from "zod";
import { authedAction } from "../../src/actions/action-wrapper.js";
import { registerPolicy, __clearPolicyRegistryForTests } from "../../src/authz/registry.js";
import { createFakeSubject, createInMemoryAuditSink } from "../../src/testing/fakes.js";

const schema = z.strictObject({ id: z.string() });

describe("authedAction()", () => {
  beforeEach(() => {
    __clearPolicyRegistryForTests();
  });

  it("devuelve UNAUTHENTICATED si getCurrentUser() resuelve null", async () => {
    const action = authedAction(
      { action: "docs.read", schema, handler: async () => "ok" },
      { getCurrentUser: async () => null, auditSink: createInMemoryAuditSink().sink }
    );

    const result = await action({ id: "1" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("UNAUTHENTICATED");
  });

  it("devuelve VALIDATION_ERROR si el input trae campos no declarados (mass-assignment)", async () => {
    const subject = createFakeSubject({ permissions: ["docs.read"] });
    const action = authedAction(
      { action: "docs.read", schema, handler: async () => "ok" },
      { getCurrentUser: async () => subject, auditSink: createInMemoryAuditSink().sink }
    );

    const result = await action({ id: "1", extra: "no-permitido" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("VALIDATION_ERROR");
  });

  it("devuelve FORBIDDEN si el subject no tiene el permiso de la acción", async () => {
    const subject = createFakeSubject({ permissions: [] });
    const action = authedAction(
      { action: "docs.read", schema, handler: async () => "ok" },
      { getCurrentUser: async () => subject, auditSink: createInMemoryAuditSink().sink }
    );

    const result = await action({ id: "1" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("FORBIDDEN");
  });

  it("devuelve NOT_FOUND si loadResource resuelve undefined", async () => {
    const subject = createFakeSubject({ permissions: ["docs.read"] });
    const action = authedAction(
      {
        action: "docs.read",
        schema,
        loadResource: async () => undefined,
        handler: async () => "ok",
      },
      { getCurrentUser: async () => subject, auditSink: createInMemoryAuditSink().sink }
    );

    const result = await action({ id: "1" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("NOT_FOUND");
  });

  it("ejecuta el handler y devuelve ok() cuando todo pasa, y audita de forma no-bloqueante", async () => {
    const subject = createFakeSubject({ permissions: ["docs.read"] });
    const auditSink = createInMemoryAuditSink();
    const action = authedAction(
      {
        action: "docs.read",
        schema,
        handler: async (input) => ({ id: input.id, title: "Documento" }),
      },
      { getCurrentUser: async () => subject, auditSink: auditSink.sink }
    );

    const result = await action({ id: "1" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.title).toBe("Documento");
    }

    // La auditoría es fire-and-forget: esperamos un tick para que se resuelva.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(auditSink.entries).toHaveLength(1);
    expect(auditSink.entries[0]?.actorId).toBe(subject.id);
  });

  it("devuelve MFA_REQUIRED si la acción exige AAL2 fresco y no lo hay", async () => {
    const subject = createFakeSubject({ permissions: ["docs.read"], aal: "aal1" });
    const action = authedAction(
      { action: "docs.read", schema, requireMfa: true, handler: async () => "ok" },
      { getCurrentUser: async () => subject, auditSink: createInMemoryAuditSink().sink }
    );

    const result = await action({ id: "1" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("MFA_REQUIRED");
  });

  it("permite la acción con AAL2 fresco cuando se requiere MFA", async () => {
    const subject = createFakeSubject({
      permissions: ["docs.read"],
      aal: "aal2",
      aalAuthenticatedAt: new Date().toISOString(),
    });
    const action = authedAction(
      { action: "docs.read", schema, requireMfa: true, handler: async () => "ok" },
      { getCurrentUser: async () => subject, auditSink: createInMemoryAuditSink().sink }
    );

    const result = await action({ id: "1" });
    expect(result.ok).toBe(true);
  });

  it("devuelve MFA_REQUIRED si el AAL2 existe pero está fuera de la ventana de frescura", async () => {
    const staleAal2 = new Date(Date.now() - 10 * 60 * 1000).toISOString(); // hace 10 min
    const subject = createFakeSubject({ permissions: ["docs.read"], aal: "aal2", aalAuthenticatedAt: staleAal2 });
    const action = authedAction(
      { action: "docs.read", schema, requireMfa: true, mfaFreshnessMs: 5 * 60 * 1000, handler: async () => "ok" },
      { getCurrentUser: async () => subject, auditSink: createInMemoryAuditSink().sink }
    );

    const result = await action({ id: "1" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("MFA_REQUIRED");
  });

  it("respeta la PolicyFn (ABAC) registrada para la acción", async () => {
    registerPolicy<{ ownerId: string }>("docs.edit", (subj, _a, resource) => resource.ownerId === subj.id);

    const subject = createFakeSubject({ id: "owner-1", permissions: ["docs.edit"] });
    const action = authedAction(
      {
        action: "docs.edit",
        schema,
        loadResource: async (input) => ({ ownerId: input.id === "1" ? "owner-1" : "owner-2" }),
        handler: async () => "editado",
      },
      { getCurrentUser: async () => subject, auditSink: createInMemoryAuditSink().sink }
    );

    const allowed = await action({ id: "1" });
    expect(allowed.ok).toBe(true);

    const denied = await action({ id: "2" });
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.error.code).toBe("FORBIDDEN");
  });

  it("bloquea con RATE_LIMITED cuando el rateLimiter inyectado deniega", async () => {
    const subject = createFakeSubject({ permissions: ["docs.read"] });
    const action = authedAction(
      {
        action: "docs.read",
        schema,
        rateLimiter: async () => false,
        handler: async () => "ok",
      },
      { getCurrentUser: async () => subject, auditSink: createInMemoryAuditSink().sink }
    );

    const result = await action({ id: "1" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("RATE_LIMITED");
  });

  it("aplica sanitize() a la salida del handler antes de devolver ok()", async () => {
    const subject = createFakeSubject({ permissions: ["docs.read"] });
    const action = authedAction(
      {
        action: "docs.read",
        schema,
        handler: async () => ({ title: "Documento", internalSecret: "no-debe-salir" }),
        sanitize: (output) => ({ title: output.title }),
      },
      { getCurrentUser: async () => subject, auditSink: createInMemoryAuditSink().sink }
    );

    const result = await action({ id: "1" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toEqual({ title: "Documento" });
    }
  });

  it("mapea un error inesperado del handler a INTERNAL_ERROR sin filtrar el mensaje original", async () => {
    const subject = createFakeSubject({ permissions: ["docs.read"] });
    const action = authedAction(
      {
        action: "docs.read",
        schema,
        handler: async () => {
          throw new Error("detalle interno sensible");
        },
      },
      { getCurrentUser: async () => subject, auditSink: createInMemoryAuditSink().sink }
    );

    const result = await action({ id: "1" });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("INTERNAL_ERROR");
      expect(result.error.message).not.toContain("detalle interno sensible");
    }
  });

  it("re-lanza las excepciones de control de flujo de Next.js (redirect/notFound) en vez de mapearlas", async () => {
    const subject = createFakeSubject({ permissions: ["docs.read"] });
    const action = authedAction(
      {
        action: "docs.read",
        schema,
        handler: async () => {
          throw new Error("__NEXT_REDIRECT__");
        },
      },
      { getCurrentUser: async () => subject, auditSink: createInMemoryAuditSink().sink }
    );

    await expect(action({ id: "1" })).rejects.toThrow("__NEXT_REDIRECT__");
  });
});
