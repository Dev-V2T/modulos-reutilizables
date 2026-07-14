import { z } from "zod";
import { createTransitionAction } from "@modulos/business-rules/transitions";
import type { ActionDeps, Subject } from "@modulos/security-core";
import {
  ticketStatusMachine,
  type TicketState,
  type TicketStateResource,
  type TicketTransitionContext,
} from "../state-machine.js";

export const changeTicketStatusInputSchema = z.strictObject({
  ticketId: z.uuid({ message: "Identificador de ticket inválido." }),
  /** Requerido por la transición "cancel" (motivo de cancelación); ignorado por el resto. */
  reason: z.string().min(1).max(2000).optional(),
});
export type ChangeTicketStatusInput = z.infer<typeof changeTicketStatusInputSchema>;

/** Forma del ticket que necesita este wrapper: `TicketStateResource` + el status actual. */
export type ChangeableTicketResource = TicketStateResource & { readonly status: TicketState };

export interface ChangeTicketStatusDeps<TResource extends ChangeableTicketResource, TOutput> {
  /** Carga el ticket real (Supabase). `undefined` -> NOT_FOUND automático. */
  loadResource: (input: ChangeTicketStatusInput, subject: Subject) => Promise<TResource | undefined>;
  /**
   * Persiste el nuevo `status` (`to`, ya resuelto por `ticketStatusMachine`
   * — nunca lo elige el cliente). Debe grabar además los campos derivados
   * del `to` concreto cuando aplique (`resolvedAt` al llegar a "resolved",
   * `closedAt` al llegar a "closed"), y lanzar `AppError("CONFLICT")` si el
   * UPDATE condicional (`WHERE status = <from>`) afectó 0 filas. No
   * implementado acá: depende del schema real de la tabla `tickets`.
   */
  persist: (
    input: ChangeTicketStatusInput,
    resource: TResource,
    to: TicketState,
    subject: Subject
  ) => Promise<TOutput>;
}

/**
 * Factory que arma UNA Server Action de transición de status de ticket
 * (ej. `"start_work"`, `"resolve"`, `"close"`, `"cancel"`) sobre
 * `createTransitionAction()` de `@modulos/business-rules` — reutiliza el
 * mismo motor de autorización + guard + auditoría que ya usa el resto del
 * ecosistema, nunca reimplementa esos pasos. Llamar una vez por transición
 * (una acción por `transitionName`), no una acción genérica "cambiar a
 * cualquier estado": el estado destino nunca lo elige el cliente (ver
 * README de `business-rules`).
 */
export function createChangeTicketStatusAction<TResource extends ChangeableTicketResource, TOutput>(
  transitionName: string,
  deps: ChangeTicketStatusDeps<TResource, TOutput>,
  actionDeps: ActionDeps = {}
) {
  return createTransitionAction<TicketState, ChangeTicketStatusInput, TResource, TOutput, TicketTransitionContext>(
    {
      machine: ticketStatusMachine,
      transitionName,
      schema: changeTicketStatusInputSchema,
      getState: (resource) => resource.status,
      loadResource: deps.loadResource,
      guardContext: (input) => ({ reason: input.reason }),
      persist: deps.persist,
    },
    actionDeps
  );
}
