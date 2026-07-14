import { z } from "zod";
import { authedAction, type ActionDeps, type Subject } from "@modulos/security-core";
import type { TicketCommentVisibility } from "../types.js";

export const addTicketCommentInputSchema = z.strictObject({
  ticketId: z.uuid({ message: "Identificador de ticket inválido." }),
  body: z.string().min(1, "El comentario no puede estar vacío.").max(10_000),
  visibility: z.enum(["public", "internal"] satisfies readonly TicketCommentVisibility[]),
});
export type AddTicketCommentInput = z.infer<typeof addTicketCommentInputSchema>;

/** Subconjunto de `Ticket` que necesita el handler de comentarios. */
export interface CommentableTicketResource {
  readonly id: string;
  readonly channel: "internal" | "customer";
}

export interface AddTicketCommentDeps<TResource extends CommentableTicketResource, TOutput> {
  /** Carga el ticket real. `undefined` -> NOT_FOUND automático. */
  loadResource: (input: AddTicketCommentInput, subject: Subject) => Promise<TResource | undefined>;
  /**
   * Inserta el comentario y, si `visibility === "public"` y todavía no
   * había respuesta (`firstRespondedAt` nulo), debe grabar
   * `firstRespondedAt = now` en el ticket (para que `isFirstResponseBreached`
   * de `../sla.js` deje de aplicar). No implementado acá: depende del
   * schema real de las tablas `tickets`/`ticket_comments`.
   */
  persist: (input: AddTicketCommentInput, resource: TResource, subject: Subject) => Promise<TOutput>;
}

/**
 * Server Action para agregar un comentario o nota interna a un ticket.
 * Acción propia (`"tickets.comment"`), separada de `"tickets.update_status"`
 * y `"tickets.assign"`: un agente puede tener permiso para comentar sin
 * poder cambiar el status ni reasignar, y viceversa — no colapsar estos
 * permisos en uno solo por conveniencia (ver README §"Decisiones y
 * supuestos").
 *
 * La verificación de que un comentario `internal` nunca llegue a un
 * requester sin cuenta de agente NO es responsabilidad de este paquete: es
 * responsabilidad de la capa de lectura del proyecto consumidor (la query/
 * RLS que arma la vista del portal de cliente debe filtrar
 * `visibility = 'public'` explícitamente). Documentado como limitación
 * conocida en el README.
 */
export function createAddTicketCommentAction<TResource extends CommentableTicketResource, TOutput>(
  deps: AddTicketCommentDeps<TResource, TOutput>,
  actionDeps: ActionDeps = {}
) {
  return authedAction<AddTicketCommentInput, TResource, TOutput>(
    {
      action: "tickets.comment",
      schema: addTicketCommentInputSchema,
      loadResource: deps.loadResource,
      handler: async (input, resource, subject) => deps.persist(input, resource, subject),
      auditMetadata: (input) => ({ ticketId: input.ticketId, visibility: input.visibility }),
    },
    actionDeps
  );
}
