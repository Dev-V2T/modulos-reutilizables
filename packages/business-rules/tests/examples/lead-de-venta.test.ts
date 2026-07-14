import { describe, expect, it } from "vitest";
import { defineStateMachine } from "../../src/state-machine.js";
import { leadDeVentaDefinition, type LeadResource } from "../../src/examples/lead-de-venta.js";

describe("ejemplo: lead-de-venta — recorrido completo del ciclo de vida", () => {
  const machine = defineStateMachine(leadDeVentaDefinition);

  it("camino ganado: nuevo -> contactado -> calificado -> propuesta_enviada -> negociacion -> ganado", async () => {
    const resource: LeadResource = { id: "lead-1", montoEstimado: 5000, montoCerrado: 4500 };

    const r1 = await machine.resolveTransition({ from: "nuevo", name: "contactar", resource });
    expect(r1).toEqual({ ok: true, to: "contactado" });

    const r2 = await machine.resolveTransition({ from: "contactado", name: "calificar", resource });
    expect(r2).toEqual({ ok: true, to: "calificado" });

    const r3 = await machine.resolveTransition({ from: "calificado", name: "enviar_propuesta", resource });
    expect(r3).toEqual({ ok: true, to: "propuesta_enviada" });

    const r4 = await machine.resolveTransition({ from: "propuesta_enviada", name: "negociar", resource });
    expect(r4).toEqual({ ok: true, to: "negociacion" });

    const r5 = await machine.resolveTransition({ from: "negociacion", name: "marcar_ganado", resource });
    expect(r5).toEqual({ ok: true, to: "ganado" });

    // Una vez ganado, no hay transición "marcar_ganado" definida desde "ganado".
    const r6 = await machine.resolveTransition({ from: "ganado", name: "marcar_ganado", resource });
    expect(r6.ok).toBe(false);
  });

  it("camino perdido + reapertura: requiere motivo, y reabrir vuelve a 'nuevo'", async () => {
    const resource: LeadResource = { id: "lead-2", montoEstimado: null, montoCerrado: null };

    const sinMotivo = await machine.resolveTransition({
      from: "contactado",
      name: "marcar_perdido",
      resource,
      context: {},
    });
    expect(sinMotivo.ok).toBe(false);

    const conMotivo = await machine.resolveTransition({
      from: "contactado",
      name: "marcar_perdido",
      resource,
      context: { motivoPerdida: "no responde" },
    });
    expect(conMotivo).toEqual({ ok: true, to: "perdido" });

    const reabierto = await machine.resolveTransition({ from: "perdido", name: "reabrir", resource });
    expect(reabierto).toEqual({ ok: true, to: "nuevo" });
  });

  it("no se puede enviar propuesta sin monto estimado, ni marcar ganado sin monto cerrado", async () => {
    const sinMontoEstimado = await machine.resolveTransition({
      from: "calificado",
      name: "enviar_propuesta",
      resource: { id: "lead-3", montoEstimado: null, montoCerrado: null },
    });
    expect(sinMontoEstimado.ok).toBe(false);

    const sinMontoCerrado = await machine.resolveTransition({
      from: "negociacion",
      name: "marcar_ganado",
      resource: { id: "lead-3", montoEstimado: 1000, montoCerrado: null },
    });
    expect(sinMontoCerrado.ok).toBe(false);
  });
});
