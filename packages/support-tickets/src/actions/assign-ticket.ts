import { z } from "zod";
import { authedAction, type ActionDeps, type Subject } from "@modulos/security-core";

export const assignTicketInputSchema = z.strictObject({
  ticketId: z.uuid({ message: "Identificador de ticket inválido." }),
  assigneeId: z.uuid({ message: "Identificador de responsable inválido." }),
});
export type AssignTicketInput = z.infer<typeof assignTicketInputSchema>;

/** Subconjunto de `Ticket` que necesita el handler de asignación. */
export interface AssignableTicketResource {
  readonly id: string;
  readonly status: string;
  readonly assigneeId: string | null;
}

export interface AssignTicketDeps<TResource extends AssignableTicketResource, TOutput> {
  /** Carga el ticket real (Supabase). `undefined` -> NOT_FOUND automático (ver `authedAction`). */
  loadResource: (input: AssignTicketInput, subject: Subject) => Promise<TResource | undefined>;
  /**
   * Debe, en una sola escritura (transacción o UPDATE condicional):
   *   1. Persistir `assigneeId` (+ `assignedAt`/`updatedAt`) en el ticket.
   *   2. Si `resource.status === "new"`, ADEMÁS resolver la transición
   *      "assign" de `ticketStatusMachine` (import de `../state-machine.js`)
   *      con `resolveTransition({ from: "new", name: "assign", resource:
   *      { ...resource, assigneeId: input.assigneeId } })` — pasando el
   *      `assigneeId` YA actualizado para que el guard `assigneeId !==
   *      null` pase — y persistir `status: "open"` junto con el paso 1.
   *      NO volver a llamar `can()`: la autorización de "tickets.assign"
   *      ya la evaluó `authedAction()` antes de llegar acá.
   *   3. Si la fila no se actualizó (concurrencia: alguien reasignó entre
   *      `loadResource` y acá), lanzar `new AppError("CONFLICT")` en vez de
   *      asumir éxito — mismo patrón que `crud-kit`/`createTransitionAction`.
   *
   * No implementado en este paquete: depende 100% del schema real de la
   * tabla `tickets` del proyecto consumidor.
   */
  persist: (input: AssignTicketInput, resource: TResource, subject: Subject) => Promise<TOutput>;
}

/**
 * Server Action de asignación/reasignación de un ticket a un responsable.
 * Es una `authedAction` PLANA (no una transición de `ticketStatusMachine`):
 * reasignar un ticket que ya está `in_progress` no cambia su status, solo
 * el `assigneeId`. Ver el comentario largo en `deps.persist` sobre el único
 * caso (primera asignación) en el que sí corresponde mover el status, y
 * por qué esa lógica vive en `persist` reutilizando
 * `ticketStatusMachine.resolveTransition()` en vez de reimplementarla acá.
 */
export function createAssignTicketAction<TResource extends AssignableTicketResource, TOutput>(
  deps: AssignTicketDeps<TResource, TOutput>,
  actionDeps: ActionDeps = {}
) {
  return authedAction<AssignTicketInput, TResource, TOutput>(
    {
      action: "tickets.assign",
      schema: assignTicketInputSchema,
      loadResource: deps.loadResource,
      handler: async (input, resource, subject) => deps.persist(input, resource, subject),
      auditMetadata: (input) => ({ ticketId: input.ticketId, assigneeId: input.assigneeId }),
    },
    actionDeps
  );
}
