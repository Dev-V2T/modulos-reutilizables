import { beforeEach, describe, expect, it } from "vitest";
import { registerPolicy } from "@modulos/security-core";
import { defineStateMachine } from "../src/state-machine.js";
import { leadDeVentaDefinition, type LeadResource } from "../src/examples/lead-de-venta.js";
import { documentoCumplimientoDefinition } from "../src/examples/documento-cumplimiento.js";
import { createFakeSubject, resetPolicyRegistry, subjectWithPermissions } from "./fixtures/fake-security-core.js";

beforeEach(() => {
  resetPolicyRegistry();
});

function baseLead(overrides: Partial<LeadResource> = {}): LeadResource {
  return { id: "lead-1", montoEstimado: null, montoCerrado: null, ...overrides };
}

describe("defineStateMachine — validación de construcción", () => {
  it("lanza si `id` está vacío", () => {
    expect(() =>
      defineStateMachine({
        id: "",
        states: ["a"],
        initial: "a",
        transitions: [{ name: "n", from: "a", to: "a", action: "x" }],
      })
    ).toThrow();
  });

  it("lanza si `states` está vacío", () => {
    expect(() => defineStateMachine({ id: "m", states: [], initial: "a", transitions: [] })).toThrow(/states/);
  });

  it("lanza si `states` tiene duplicados", () => {
    expect(() =>
      defineStateMachine({
        id: "m",
        states: ["a", "a"],
        initial: "a",
        transitions: [{ name: "n", from: "a", to: "a", action: "x" }],
      })
    ).toThrow(/duplicados/);
  });

  it("lanza si `initial` no está en `states`", () => {
    expect(() =>
      defineStateMachine({
        id: "m",
        states: ["a", "b"],
        initial: "c",
        transitions: [{ name: "n", from: "a", to: "b", action: "x" }],
      })
    ).toThrow(/initial/);
  });

  it("lanza si `transitions` está vacío", () => {
    expect(() => defineStateMachine({ id: "m", states: ["a"], initial: "a", transitions: [] })).toThrow(/transitions/);
  });

  it("lanza si una transición no tiene `action`", () => {
    expect(() =>
      defineStateMachine({
        id: "m",
        states: ["a", "b"],
        initial: "a",
        transitions: [{ name: "n", from: "a", to: "b", action: "" }],
      })
    ).toThrow(/action/);
  });

  it("lanza si una transición apunta a un `to` desconocido", () => {
    expect(() =>
      defineStateMachine({
        id: "m",
        states: ["a", "b"],
        initial: "a",
        transitions: [{ name: "n", from: "a", to: "c", action: "x" }],
      })
    ).toThrow(/to/);
  });

  it("lanza si una transición referencia un `from` desconocido", () => {
    expect(() =>
      defineStateMachine({
        id: "m",
        states: ["a", "b"],
        initial: "a",
        transitions: [{ name: "n", from: "c", to: "b", action: "x" }],
      })
    ).toThrow(/from/);
  });

  it("lanza si una transición tiene `from` array vacío", () => {
    expect(() =>
      defineStateMachine({
        id: "m",
        states: ["a", "b"],
        initial: "a",
        transitions: [{ name: "n", from: [], to: "b", action: "x" }],
      })
    ).toThrow(/vacío/);
  });

  it("lanza si dos transiciones comparten `name` con `from` superpuesto", () => {
    expect(() =>
      defineStateMachine({
        id: "m",
        states: ["a", "b", "c"],
        initial: "a",
        transitions: [
          { name: "avanzar", from: "a", to: "b", action: "x" },
          { name: "avanzar", from: ["a", "c"], to: "c", action: "y" },
        ],
      })
    ).toThrow(/superpuestos/);
  });

  it('lanza si una transición comodín ("*") colisiona de nombre con cualquier otra', () => {
    expect(() =>
      defineStateMachine({
        id: "m",
        states: ["a", "b"],
        initial: "a",
        transitions: [
          { name: "archivar", from: "a", to: "b", action: "x" },
          { name: "archivar", from: "*", to: "b", action: "y" },
        ],
      })
    ).toThrow(/superpuestos/);
  });

  it("permite dos transiciones con el mismo `name` si sus `from` NO se superponen", () => {
    expect(() =>
      defineStateMachine({
        id: "m",
        states: ["a", "b", "c", "d"],
        initial: "a",
        transitions: [
          { name: "avanzar", from: "a", to: "b", action: "x" },
          { name: "avanzar", from: "c", to: "d", action: "x" },
        ],
      })
    ).not.toThrow();
  });

  it("construye sin lanzar los dos ejemplos incluidos en el paquete", () => {
    expect(() => defineStateMachine(leadDeVentaDefinition)).not.toThrow();
    expect(() => defineStateMachine(documentoCumplimientoDefinition)).not.toThrow();
  });
});

describe("getTransition / listTransitionsFrom — estructural, sin autorización", () => {
  const machine = defineStateMachine(leadDeVentaDefinition);

  it("lista las transiciones definidas desde un estado, en el orden de la config", () => {
    const names = machine.listTransitionsFrom("calificado").map((t) => t.name);
    expect(names).toEqual(["enviar_propuesta", "marcar_perdido"]);
  });

  it("getTransition resuelve por (from, name) y no por name solo", () => {
    expect(machine.getTransition("nuevo", "contactar")).toBeDefined();
    expect(machine.getTransition("ganado", "contactar")).toBeUndefined();
  });

  it("resuelve una transición comodín (\"*\") desde cualquier estado declarado", () => {
    const doc = defineStateMachine(documentoCumplimientoDefinition);
    expect(doc.getTransition("publicado", "archivar")).toBeDefined();
    expect(doc.getTransition("borrador", "archivar")).toBeDefined();
    expect(doc.getTransition("archivado", "archivar")).toBeDefined();
  });
});

describe("resolveTransition — estructural + guard, SIN evaluar `can()`", () => {
  const machine = defineStateMachine(leadDeVentaDefinition);

  it("UNKNOWN_TRANSITION si la transición no está definida desde ese estado", async () => {
    const r = await machine.resolveTransition({ from: "ganado", name: "contactar", resource: baseLead() });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("UNKNOWN_TRANSITION");
  });

  it("ok:true con el `to` correcto cuando no hay guard", async () => {
    const r = await machine.resolveTransition({ from: "nuevo", name: "contactar", resource: baseLead() });
    expect(r).toEqual({ ok: true, to: "contactado" });
  });

  it("GUARD_REJECTED si el guard devuelve false", async () => {
    const r = await machine.resolveTransition({
      from: "calificado",
      name: "enviar_propuesta",
      resource: baseLead({ montoEstimado: null }),
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("GUARD_REJECTED");
  });

  it("ok:true si el guard pasa", async () => {
    const r = await machine.resolveTransition({
      from: "calificado",
      name: "enviar_propuesta",
      resource: baseLead({ montoEstimado: 1000 }),
    });
    expect(r).toEqual({ ok: true, to: "propuesta_enviada" });
  });

  it("el guard recibe `context` (no `resource`) cuando la regla depende del request", async () => {
    const rejected = await machine.resolveTransition({
      from: "negociacion",
      name: "marcar_perdido",
      resource: baseLead(),
      context: {},
    });
    expect(rejected.ok).toBe(false);

    const accepted = await machine.resolveTransition({
      from: "negociacion",
      name: "marcar_perdido",
      resource: baseLead(),
      context: { motivoPerdida: "precio" },
    });
    expect(accepted).toEqual({ ok: true, to: "perdido" });
  });
});

describe("canFire — estructural + can() de security-core + guard, en ese orden", () => {
  const machine = defineStateMachine(leadDeVentaDefinition);

  it("UNKNOWN_TRANSITION antes de evaluar cualquier permiso", async () => {
    const subject = createFakeSubject({ permissions: [] });
    const r = await machine.canFire({ subject, from: "ganado", name: "contactar", resource: baseLead() });
    expect(r).toEqual(expect.objectContaining({ allowed: false, reason: "UNKNOWN_TRANSITION" }));
  });

  it("FORBIDDEN si el subject no tiene el permiso (RBAC puro de security-core)", async () => {
    const subject = createFakeSubject({ permissions: [] });
    const r = await machine.canFire({ subject, from: "nuevo", name: "contactar", resource: baseLead() });
    expect(r).toEqual(expect.objectContaining({ allowed: false, reason: "FORBIDDEN" }));
  });

  it("GUARD_REJECTED si tiene permiso pero el guard no pasa", async () => {
    const subject = subjectWithPermissions(["lead:enviar_propuesta"]);
    const r = await machine.canFire({
      subject,
      from: "calificado",
      name: "enviar_propuesta",
      resource: baseLead({ montoEstimado: null }),
    });
    expect(r).toEqual(expect.objectContaining({ allowed: false, reason: "GUARD_REJECTED" }));
  });

  it("allowed:true si tiene permiso, la transición existe y el guard pasa", async () => {
    const subject = subjectWithPermissions(["lead:enviar_propuesta"]);
    const r = await machine.canFire({
      subject,
      from: "calificado",
      name: "enviar_propuesta",
      resource: baseLead({ montoEstimado: 500 }),
    });
    expect(r).toEqual({ allowed: true, to: "propuesta_enviada" });
  });

  it("respeta una PolicyFn ABAC registrada en security-core — no reimplementa autorización propia", async () => {
    registerPolicy<LeadResource>("lead:contactar", (_subject, _action, resource) => resource.id === "solo-este");
    const subject = subjectWithPermissions(["lead:contactar"]);

    const denied = await machine.canFire({
      subject,
      from: "nuevo",
      name: "contactar",
      resource: baseLead({ id: "otro-lead" }),
    });
    expect(denied.allowed).toBe(false);

    const allowed = await machine.canFire({
      subject,
      from: "nuevo",
      name: "contactar",
      resource: baseLead({ id: "solo-este" }),
    });
    expect(allowed.allowed).toBe(true);
  });
});

describe("listAllowedTransitions — para UI: filtra por permiso Y guard, no solo por estructura", () => {
  const machine = defineStateMachine(leadDeVentaDefinition);

  it("no devuelve transiciones para las que falta el permiso", async () => {
    const subject = subjectWithPermissions(["lead:marcar_perdido"]);
    // `context.motivoPerdida` presente para que el guard de "marcar_perdido"
    // pase y este test aísle específicamente el filtro de PERMISO (no el de
    // guard) — el guard se cubre en el test siguiente.
    const result = await machine.listAllowedTransitions({
      subject,
      from: "calificado",
      resource: baseLead(),
      context: { motivoPerdida: "algo" },
    });
    expect(result.map((t) => t.name)).toEqual(["marcar_perdido"]);
  });

  it("no devuelve transiciones cuyo guard no pasa, aunque el permiso esté", async () => {
    const subject = subjectWithPermissions(["lead:enviar_propuesta", "lead:marcar_perdido"]);
    const sinMonto = await machine.listAllowedTransitions({
      subject,
      from: "calificado",
      resource: baseLead({ montoEstimado: null }),
      context: {},
    });
    expect(sinMonto.map((t) => t.name)).toEqual([]);

    const conMonto = await machine.listAllowedTransitions({
      subject,
      from: "calificado",
      resource: baseLead({ montoEstimado: 1000 }),
      context: {},
    });
    expect(conMonto.map((t) => t.name)).toEqual(["enviar_propuesta"]);
  });

  it("devuelve todas las estructuralmente disponibles si el subject tiene todos los permisos y guards pasan", async () => {
    const subject = subjectWithPermissions(["lead:enviar_propuesta", "lead:marcar_perdido"]);
    const result = await machine.listAllowedTransitions({
      subject,
      from: "calificado",
      resource: baseLead({ montoEstimado: 1000 }),
      context: { motivoPerdida: "precio" },
    });
    expect(result.map((t) => t.name).sort()).toEqual(["enviar_propuesta", "marcar_perdido"]);
  });
});
