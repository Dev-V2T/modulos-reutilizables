import type { StateMachineDefinition } from "../types.js";

/**
 * Ejemplo de configuración: ciclo de vida de un lead de venta.
 *
 * Es SOLO un ejemplo — demuestra que el motor de `business-rules` es
 * agnóstico de negocio: esta config podría vivir perfectamente en el
 * repo de un cliente concreto (ej. SaaSConcesionarias), no acá. Se incluye
 * en el paquete como referencia de uso y como fixture de los tests (ver
 * `tests/examples/lead-de-venta.test.ts`).
 */
export type LeadState =
  | "nuevo"
  | "contactado"
  | "calificado"
  | "propuesta_enviada"
  | "negociacion"
  | "ganado"
  | "perdido";

export interface LeadResource {
  id: string;
  /** Monto estimado de la oportunidad; requerido antes de enviar una propuesta. */
  montoEstimado: number | null;
  /** Monto de cierre; requerido antes de marcar el lead como ganado. */
  montoCerrado: number | null;
}

/** Datos que no vienen del recurso sino del propio request (ej. un motivo tipeado por el usuario). */
export interface LeadTransitionContext {
  motivoPerdida?: string;
}

export const leadDeVentaDefinition: StateMachineDefinition<LeadState, LeadResource, LeadTransitionContext> = {
  id: "lead-de-venta",
  states: ["nuevo", "contactado", "calificado", "propuesta_enviada", "negociacion", "ganado", "perdido"],
  initial: "nuevo",
  transitions: [
    {
      name: "contactar",
      from: "nuevo",
      to: "contactado",
      action: "lead:contactar",
      description: "Se registró el primer contacto con el lead.",
    },
    {
      name: "calificar",
      from: "contactado",
      to: "calificado",
      action: "lead:calificar",
      description: "El lead cumple el criterio mínimo de calificación (BANT/similar).",
    },
    {
      name: "enviar_propuesta",
      from: "calificado",
      to: "propuesta_enviada",
      action: "lead:enviar_propuesta",
      guard: ({ resource }) => typeof resource.montoEstimado === "number" && resource.montoEstimado > 0,
      description: "No se puede enviar una propuesta sin un monto estimado (> 0) cargado en el lead.",
    },
    {
      name: "negociar",
      from: "propuesta_enviada",
      to: "negociacion",
      action: "lead:negociar",
      description: "El prospecto respondió la propuesta y hay negociación activa.",
    },
    {
      name: "marcar_ganado",
      from: "negociacion",
      to: "ganado",
      action: "lead:marcar_ganado",
      guard: ({ resource }) => typeof resource.montoCerrado === "number" && resource.montoCerrado > 0,
      description: "Un lead solo se marca ganado con un monto de cierre (> 0) cargado.",
    },
    {
      name: "marcar_perdido",
      from: ["contactado", "calificado", "propuesta_enviada", "negociacion"],
      to: "perdido",
      action: "lead:marcar_perdido",
      guard: ({ context }) => Boolean(context.motivoPerdida && context.motivoPerdida.trim() !== ""),
      description:
        "Requiere un motivo de pérdida no vacío. Nótese que este guard lee `context` (dato del request), no " +
        "`resource`: el motivo no se persiste como parte del lead antes de esta transición, viene con ella.",
    },
    {
      name: "reabrir",
      from: "perdido",
      to: "nuevo",
      action: "lead:reabrir",
      description: "Reapertura manual de un lead previamente marcado como perdido.",
    },
  ],
};
