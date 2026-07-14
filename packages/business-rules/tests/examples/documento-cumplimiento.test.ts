import { beforeEach, describe, expect, it } from "vitest";
import { registerPolicy } from "@modulos/security-core";
import { defineStateMachine } from "../../src/state-machine.js";
import {
  documentoCumplimientoDefinition,
  type DocumentoResource,
} from "../../src/examples/documento-cumplimiento.js";
import { resetPolicyRegistry, subjectWithPermissions } from "../fixtures/fake-security-core.js";

beforeEach(() => {
  resetPolicyRegistry();
});

describe("ejemplo: documento-cumplimiento — recorrido completo del ciclo de vida", () => {
  const machine = defineStateMachine(documentoCumplimientoDefinition);

  it("camino aprobado + publicado, con guard de revisión completada", async () => {
    const resource: DocumentoResource = { id: "doc-1", autorId: "autor-1", revisadoEn: null };

    const r1 = await machine.resolveTransition({ from: "borrador", name: "enviar_a_revision", resource });
    expect(r1).toEqual({ ok: true, to: "en_revision" });

    const r2 = await machine.resolveTransition({ from: "en_revision", name: "aprobar", resource });
    expect(r2).toEqual({ ok: true, to: "aprobado" });

    // Sin `revisadoEn` seteado todavía, publicar debe rechazarse por guard.
    const sinRevision = await machine.resolveTransition({ from: "aprobado", name: "publicar", resource });
    expect(sinRevision.ok).toBe(false);

    const revisado: DocumentoResource = { ...resource, revisadoEn: new Date().toISOString() };
    const conRevision = await machine.resolveTransition({ from: "aprobado", name: "publicar", resource: revisado });
    expect(conRevision).toEqual({ ok: true, to: "publicado" });
  });

  it("camino rechazado: requiere motivo, y permite reenviar a revisión", async () => {
    const resource: DocumentoResource = { id: "doc-2", autorId: "autor-1", revisadoEn: null };

    const sinMotivo = await machine.resolveTransition({
      from: "en_revision",
      name: "rechazar",
      resource,
      context: {},
    });
    expect(sinMotivo.ok).toBe(false);

    const conMotivo = await machine.resolveTransition({
      from: "en_revision",
      name: "rechazar",
      resource,
      context: { motivoRechazo: "falta evidencia" },
    });
    expect(conMotivo).toEqual({ ok: true, to: "rechazado" });

    const reenviado = await machine.resolveTransition({ from: "rechazado", name: "reenviar_a_revision", resource });
    expect(reenviado).toEqual({ ok: true, to: "en_revision" });
  });

  it('"archivar" (comodín "*") está disponible desde cualquier estado, incluido uno ya archivado', async () => {
    const resource: DocumentoResource = { id: "doc-3", autorId: "autor-1", revisadoEn: null };

    for (const from of ["borrador", "en_revision", "aprobado", "rechazado", "publicado", "archivado"] as const) {
      const r = await machine.resolveTransition({ from, name: "archivar", resource });
      expect(r).toEqual({ ok: true, to: "archivado" });
    }
  });

  it(
    'la regla de "cuatro ojos" en "aprobar" (revisor != autor) NO es un guard: se implementa como PolicyFn ' +
      "registrada en security-core, evaluada por can()",
    async () => {
      registerPolicy<DocumentoResource>("documento:aprobar", (subject, _action, resource) => resource.autorId !== subject.id);

      const resource: DocumentoResource = { id: "doc-4", autorId: "autor-1", revisadoEn: null };
      const subjectAutor = subjectWithPermissions(["documento:aprobar"], { id: "autor-1" });
      const subjectRevisor = subjectWithPermissions(["documento:aprobar"], { id: "revisor-2" });

      const negado = await machine.canFire({ subject: subjectAutor, from: "en_revision", name: "aprobar", resource });
      expect(negado).toEqual(expect.objectContaining({ allowed: false, reason: "FORBIDDEN" }));

      const permitido = await machine.canFire({ subject: subjectRevisor, from: "en_revision", name: "aprobar", resource });
      expect(permitido).toEqual({ allowed: true, to: "aprobado" });
    }
  );
});
