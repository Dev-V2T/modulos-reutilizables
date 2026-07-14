import { beforeEach, describe, expect, it, vi } from "vitest";

// `createTransitionAction` importa `authedAction` de `@modulos/security-core`,
// que a su vez importa `next/headers` (origin check) y `next/navigation`
// (unstable_rethrow) a nivel de módulo. Se mockean acá exactamente igual que
// en la propia test suite de security-core y de crud-kit, para poder testear
// esta integración sin un runtime de Next.js real.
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
import { registerPolicy, type Subject } from "@modulos/security-core";
import { defineStateMachine } from "../src/state-machine.js";
import { createTransitionAction } from "../src/transitions/transition-action.js";
import {
  documentoCumplimientoDefinition,
  type DocumentoResource,
  type DocumentoState,
} from "../src/examples/documento-cumplimiento.js";
import { createInMemoryAuditSink, resetPolicyRegistry, subjectWithPermissions } from "./fixtures/fake-security-core.js";

beforeEach(() => {
  resetPolicyRegistry();
});

type DocumentoRow = DocumentoResource & { estado: DocumentoState };

function setup(seed: DocumentoRow[]) {
  const rows = new Map(seed.map((r) => [r.id, { ...r }]));
  const machine = defineStateMachine(documentoCumplimientoDefinition);
  const auditSink = createInMemoryAuditSink();
  let currentSubject: Subject | null = null;

  const idSchema = z.strictObject({ id: z.string().min(1) });
  const rechazarSchema = z.strictObject({ id: z.string().min(1), motivoRechazo: z.string().min(1).optional() });

  function makeAction<TInput>(
    transitionName: string,
    schema: z.ZodType<TInput & { id: string }>,
    opts: { guardContext?: (input: TInput & { id: string }) => { motivoRechazo?: string }; requireMfa?: boolean } = {}
  ) {
    return createTransitionAction<DocumentoState, TInput & { id: string }, DocumentoRow, DocumentoRow>(
      {
        machine,
        transitionName,
        schema,
        getState: (resource) => resource.estado,
        loadResource: async (input) => rows.get(input.id),
        guardContext: opts.guardContext,
        requireMfa: opts.requireMfa,
        persist: async (input, resource, to) => {
          const updated = { ...resource, estado: to };
          rows.set(input.id, updated);
          return updated;
        },
      },
      {
        getCurrentUser: async () => currentSubject,
        auditSink: auditSink.sink,
      }
    );
  }

  return {
    rows,
    auditSink,
    machine,
    enviarARevision: makeAction("enviar_a_revision", idSchema),
    aprobar: makeAction("aprobar", idSchema),
    aprobarConMfa: makeAction("aprobar", idSchema, { requireMfa: true }),
    publicar: makeAction("publicar", idSchema),
    rechazar: makeAction<{ motivoRechazo?: string }>("rechazar", rechazarSchema, {
      guardContext: (input) => ({ motivoRechazo: input.motivoRechazo }),
    }),
    setSubject: (s: Subject | null) => {
      currentSubject = s;
    },
  };
}

describe("createTransitionAction — construcción", () => {
  it("lanza si `transitionName` no existe en ningún estado de la máquina", () => {
    const machine = defineStateMachine(documentoCumplimientoDefinition);
    expect(() =>
      createTransitionAction({
        machine,
        transitionName: "no_existe",
        schema: z.strictObject({ id: z.string() }),
        getState: (r: DocumentoRow) => r.estado,
        loadResource: async () => undefined,
        persist: async (_i, r) => r,
      })
    ).toThrow(/no está definida/);
  });

  it("lanza si la transición tiene `action` distinto según el estado de origen", () => {
    // Se fijan explícitamente `TState`/`TResource` acá (en vez de dejar que
    // TS infiera `TResource` como `unknown` por defecto, al no haber ningún
    // guard en esta config): sin esto, `createTransitionAction()` más abajo
    // no tipecheckea, porque `getState` recibe un `resource` tipado
    // (`{ estado: string }`) mientras que `machine` quedaría con
    // `TResource = unknown` — un mismatch real de `tsc --noEmit` detectado en
    // revisión, no solo un problema en tiempo de ejecución (vitest transpila
    // sin chequear tipos, así que el test igual "pasaba").
    const machine = defineStateMachine<string, { estado: string }>({
      id: "m",
      states: ["a", "b", "c", "d"],
      initial: "a",
      transitions: [
        { name: "avanzar", from: "a", to: "b", action: "x:desde-a" },
        { name: "avanzar", from: "c", to: "d", action: "x:desde-c" },
      ],
    });

    expect(() =>
      createTransitionAction({
        machine,
        transitionName: "avanzar",
        schema: z.strictObject({ id: z.string() }),
        getState: (r: { estado: string }) => r.estado,
        loadResource: async () => undefined,
        persist: async (_i, r) => r,
      })
    ).toThrow(/más de un `action` distinto/);
  });
});

describe("createTransitionAction — flujo completo (feliz)", () => {
  it("persiste el nuevo estado y audita con `{ transition }`", async () => {
    const ctx = setup([{ id: "doc-1", autorId: "autor-1", revisadoEn: null, estado: "borrador" }]);
    ctx.setSubject(subjectWithPermissions(["documento:enviar_a_revision"]));

    const result = await ctx.enviarARevision({ id: "doc-1" });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.estado).toBe("en_revision");
    expect(ctx.rows.get("doc-1")?.estado).toBe("en_revision");

    expect(ctx.auditSink.entries).toHaveLength(1);
    expect(ctx.auditSink.entries[0]?.metadata).toEqual(expect.objectContaining({ transition: "enviar_a_revision" }));
  });
});

describe("createTransitionAction — autorización (delegada 100% a security-core, sin duplicar)", () => {
  it("FORBIDDEN si el subject no tiene el permiso — nunca llega al handler", async () => {
    const ctx = setup([{ id: "doc-1", autorId: "autor-1", revisadoEn: null, estado: "borrador" }]);
    ctx.setSubject(subjectWithPermissions([]));

    const result = await ctx.enviarARevision({ id: "doc-1" });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("FORBIDDEN");
    expect(ctx.rows.get("doc-1")?.estado).toBe("borrador");
  });

  it('respeta una PolicyFn ("cuatro ojos") registrada en security-core para "documento:aprobar"', async () => {
    registerPolicy<DocumentoRow>("documento:aprobar", (subject, _action, resource) => resource.autorId !== subject.id);

    const ctx = setup([{ id: "doc-1", autorId: "autor-1", revisadoEn: null, estado: "en_revision" }]);

    ctx.setSubject(subjectWithPermissions(["documento:aprobar"], { id: "autor-1" }));
    const denegado = await ctx.aprobar({ id: "doc-1" });
    expect(denegado.ok).toBe(false);
    if (!denegado.ok) expect(denegado.error.code).toBe("FORBIDDEN");

    ctx.setSubject(subjectWithPermissions(["documento:aprobar"], { id: "revisor-2" }));
    const aprobado = await ctx.aprobar({ id: "doc-1" });
    expect(aprobado.ok).toBe(true);
    if (aprobado.ok) expect(aprobado.data.estado).toBe("aprobado");
  });
});

describe("createTransitionAction — conflictos de negocio se mapean a CONFLICT", () => {
  it("guard rechazado (ej. publicar sin revisión completada) -> CONFLICT", async () => {
    const ctx = setup([{ id: "doc-1", autorId: "autor-1", revisadoEn: null, estado: "aprobado" }]);
    ctx.setSubject(subjectWithPermissions(["documento:publicar"]));

    const result = await ctx.publicar({ id: "doc-1" });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("CONFLICT");
      expect(result.error.fieldErrors?.transition).toEqual(["GUARD_REJECTED"]);
    }
  });

  it("transición inexistente desde el estado actual (ej. carrera de estado) -> CONFLICT, no VALIDATION_ERROR", async () => {
    // El documento ya fue aprobado por otra request entre que el cliente vio
    // el botón "aprobar" y este request: `aprobar` ya no está definida desde
    // "aprobado".
    const ctx = setup([{ id: "doc-1", autorId: "autor-1", revisadoEn: null, estado: "aprobado" }]);
    ctx.setSubject(subjectWithPermissions(["documento:aprobar"]));

    const result = await ctx.aprobar({ id: "doc-1" });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("CONFLICT");
      expect(result.error.fieldErrors?.transition).toEqual(["UNKNOWN_TRANSITION"]);
    }
  });

  it("guard que pasa (ej. rechazar con motivo) persiste normalmente", async () => {
    const ctx = setup([{ id: "doc-1", autorId: "autor-1", revisadoEn: null, estado: "en_revision" }]);
    ctx.setSubject(subjectWithPermissions(["documento:rechazar"]));

    const result = await ctx.rechazar({ id: "doc-1", motivoRechazo: "falta evidencia" });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.estado).toBe("rechazado");
  });
});

describe("createTransitionAction — `requireMfa` es un passthrough directo a authedAction()", () => {
  it("MFA_REQUIRED si el subject no tiene AAL2 fresco", async () => {
    const ctx = setup([{ id: "doc-1", autorId: "autor-1", revisadoEn: null, estado: "en_revision" }]);
    ctx.setSubject(subjectWithPermissions(["documento:aprobar"], { id: "revisor-2", aal: "aal1" }));

    const result = await ctx.aprobarConMfa({ id: "doc-1" });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("MFA_REQUIRED");
  });

  it("procede si el subject tiene AAL2 verificado dentro de la ventana de frescura", async () => {
    const ctx = setup([{ id: "doc-1", autorId: "autor-1", revisadoEn: null, estado: "en_revision" }]);
    ctx.setSubject(
      subjectWithPermissions(["documento:aprobar"], {
        id: "revisor-2",
        aal: "aal2",
        aalAuthenticatedAt: new Date().toISOString(),
      })
    );

    const result = await ctx.aprobarConMfa({ id: "doc-1" });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.estado).toBe("aprobado");
  });
});

describe("createTransitionAction — NOT_FOUND sigue siendo responsabilidad de authedAction", () => {
  it("recurso inexistente -> NOT_FOUND, sin llegar a evaluar la transición", async () => {
    const ctx = setup([]);
    ctx.setSubject(subjectWithPermissions(["documento:enviar_a_revision"]));

    const result = await ctx.enviarARevision({ id: "no-existe" });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("NOT_FOUND");
  });
});
