import type { StateMachineDefinition } from "../types.js";

/**
 * Ejemplo de configuración: ciclo de vida de un documento de cumplimiento
 * (política interna, certificado, evidencia de auditoría, ...). Igual que
 * `lead-de-venta.ts`, es solo un ejemplo — no un requisito del motor.
 *
 * Demuestra dos cosas que `lead-de-venta.ts` no cubre:
 *  - una transición comodín (`archivar`, `from: "*"`);
 *  - la frontera guard vs. `PolicyFn` para una regla que SÍ depende del
 *    subject (la regla de "cuatro ojos" en `aprobar`, ver más abajo y el
 *    README).
 */
export type DocumentoState = "borrador" | "en_revision" | "aprobado" | "rechazado" | "publicado" | "archivado";

export interface DocumentoResource {
  id: string;
  /** Subject que creó el documento — la regla de "cuatro ojos" en `aprobar` compara esto contra el revisor. */
  autorId: string;
  /** ISO 8601, se setea cuando alguien completa la revisión; `null` mientras no se revisó. */
  revisadoEn: string | null;
}

export interface DocumentoTransitionContext {
  motivoRechazo?: string;
}

export const documentoCumplimientoDefinition: StateMachineDefinition<
  DocumentoState,
  DocumentoResource,
  DocumentoTransitionContext
> = {
  id: "documento-cumplimiento",
  states: ["borrador", "en_revision", "aprobado", "rechazado", "publicado", "archivado"],
  initial: "borrador",
  transitions: [
    {
      name: "enviar_a_revision",
      from: "borrador",
      to: "en_revision",
      action: "documento:enviar_a_revision",
    },
    {
      name: "aprobar",
      from: "en_revision",
      to: "aprobado",
      action: "documento:aprobar",
      description:
        'La regla de "cuatro ojos" (el revisor no puede ser el autor del documento) NO se modela acá como ' +
        "guard: depende de `subject` (quién está aprobando) comparado contra `resource.autorId`, y un guard de " +
        "business-rules NUNCA recibe `subject` a propósito (ver types.ts / README). Se implementa registrando " +
        'una PolicyFn en security-core para "documento:aprobar": ' +
        "`registerPolicy<DocumentoResource>(\"documento:aprobar\", (subject, _action, resource) => resource.autorId !== subject.id)`. " +
        "`can()` la evalúa como parte del paso 5 de `authedAction()`, antes de que este guard (si hubiera uno) " +
        "llegue a correr.",
    },
    {
      name: "rechazar",
      from: "en_revision",
      to: "rechazado",
      action: "documento:rechazar",
      guard: ({ context }) => Boolean(context.motivoRechazo && context.motivoRechazo.trim() !== ""),
      description: "Requiere un motivo de rechazo no vacío.",
    },
    {
      name: "reenviar_a_revision",
      from: "rechazado",
      to: "en_revision",
      action: "documento:reenviar_a_revision",
    },
    {
      name: "publicar",
      from: "aprobado",
      to: "publicado",
      action: "documento:publicar",
      guard: ({ resource }) => resource.revisadoEn !== null,
      description: "No se publica un documento que no registra fecha de revisión completada.",
    },
    {
      name: "archivar",
      from: "*",
      to: "archivado",
      action: "documento:archivar",
      description: "Disponible desde cualquier estado, incluido uno ya archivado (self-loop permitido).",
    },
  ],
};
