import { defineStateMachine } from "@modulos/business-rules";
import type { StateMachine } from "@modulos/business-rules";
import type { TicketStatus } from "./types.js";

/** Alias local: el `StateId` de la máquina de status es exactamente `TicketStatus`. */
export type TicketState = TicketStatus;

/**
 * Forma mínima del ticket que necesita el motor para resolver
 * transiciones/guards. Deliberadamente un subconjunto de `Ticket` (no
 * `Ticket` completo): igual criterio que `resourceColumns` de `crud-kit` —
 * documenta cuáles campos son realmente necesarios para evaluar la máquina,
 * sin acoplarla a la forma completa de la fila Postgres.
 */
export interface TicketStateResource {
  readonly id: string;
  readonly assigneeId: string | null;
  readonly closedAt: Date | null;
}

/** Datos que no vienen del recurso sino del propio request (ej. un motivo de cancelación/espera). */
export interface TicketTransitionContext {
  readonly reason?: string;
}

/** Ventana en días durante la cual un ticket `closed` puede reabrirse sin fricción adicional. Ver guard de `reopen`. */
export const REOPEN_WINDOW_DAYS = 7;

/**
 * Máquina de estados del status de un ticket. Construida sobre
 * `defineStateMachine()` de `@modulos/business-rules` en vez de
 * reimplementar transición/guard/autorización — mismo principio que
 * `crud-kit` reutilizando `authedAction()` de `security-core` (ver
 * README §"Decisiones y supuestos").
 *
 * Notar qué NO es una transición de esta máquina: reasignar un ticket que
 * ya está `in_progress` a otro responsable NO cambia su status, así que no
 * existe una transición "reassign" acá — es una `authedAction` plana (ver
 * `src/actions/assign-ticket.ts`). La ÚNICA vez que asignar sí mueve el
 * status es la primera asignación (`new` -> `open`, transición `assign`).
 */
export const ticketStatusMachine: StateMachine<TicketState, TicketStateResource, TicketTransitionContext> =
  defineStateMachine<TicketState, TicketStateResource, TicketTransitionContext>({
    id: "support-ticket-status",
    states: [
      "new",
      "open",
      "in_progress",
      "waiting_on_requester",
      "on_hold",
      "resolved",
      "closed",
      "cancelled",
    ],
    initial: "new",
    transitions: [
      {
        name: "assign",
        from: "new",
        to: "open",
        action: "tickets.assign",
        guard: ({ resource }) => resource.assigneeId !== null,
        description:
          "Primera asignación de un responsable: mueve el ticket de la bandeja de 'sin asignar' a 'abierto'. " +
          "El guard exige que `persist()` ya haya grabado `assigneeId` antes de resolver esta transición.",
      },
      {
        name: "start_work",
        from: "open",
        to: "in_progress",
        action: "tickets.update_status",
        description: "El responsable empieza a trabajar activamente el ticket.",
      },
      {
        name: "request_info",
        from: ["open", "in_progress"],
        to: "waiting_on_requester",
        action: "tickets.update_status",
        description: "El responsable necesita información adicional del requester para continuar.",
      },
      {
        name: "resume",
        from: "waiting_on_requester",
        to: "in_progress",
        action: "tickets.update_status",
        description: "El requester respondió (o el responsable decide continuar sin esperar más).",
      },
      {
        name: "hold",
        from: "in_progress",
        to: "on_hold",
        action: "tickets.update_status",
        description: "Pausa interna (ej. depende de un tercero, de un release) que no requiere del requester.",
      },
      {
        name: "resume_from_hold",
        from: "on_hold",
        to: "in_progress",
        action: "tickets.update_status",
        description: "Se levantó el motivo de la pausa interna.",
      },
      {
        name: "resolve",
        from: ["in_progress", "waiting_on_requester"],
        to: "resolved",
        action: "tickets.resolve",
        description: "Se aplicó una solución. `persist()` debe grabar `resolvedAt`.",
      },
      {
        name: "close",
        from: "resolved",
        to: "closed",
        action: "tickets.close",
        description: "Cierre definitivo (manual o automático tras N días sin respuesta del requester). `persist()` debe grabar `closedAt`.",
      },
      {
        name: "reopen",
        from: ["resolved", "closed"],
        to: "in_progress",
        action: "tickets.reopen",
        guard: ({ resource, from, now }) => {
          // Reabrir desde "resolved" (todavía no cerrado formalmente) no
          // tiene restricción de ventana: el ticket nunca llegó a
          // considerarse resuelto en firme por el requester.
          if (from !== "closed") return true;
          // Sin `closedAt` registrado (dato faltante/legacy) se permite por
          // defecto: negar por un dato ausente sería más sorprendente que
          // permitir la reapertura — ver README, opción más segura ≠
          // siempre "denegar" cuando el dato faltante es de auditoría, no
          // de autorización.
          if (!resource.closedAt) return true;
          const elapsedMs = now.getTime() - resource.closedAt.getTime();
          return elapsedMs <= REOPEN_WINDOW_DAYS * 24 * 60 * 60 * 1000;
        },
        description:
          `Reapertura manual. Desde "closed" solo dentro de una ventana de ${REOPEN_WINDOW_DAYS} días — pasada ` +
          "esa ventana, la convención de este paquete es crear un ticket nuevo enlazado (fuera de alcance acá).",
      },
      {
        name: "cancel",
        from: ["new", "open", "in_progress", "waiting_on_requester", "on_hold"],
        to: "cancelled",
        action: "tickets.cancel",
        guard: ({ context }) => Boolean(context.reason && context.reason.trim() !== ""),
        description:
          "Cierre sin resolución (ej. duplicado, no reproducible). Requiere `reason` no vacío en el contexto. " +
          "Deliberadamente NO incluye 'resolved'/'closed'/'cancelled' en `from` (un ticket ya terminado no se cancela).",
      },
    ],
  });
