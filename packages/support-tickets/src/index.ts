/**
 * Barrel raíz de `@modulos/support-tickets`: tipos + la máquina de estados
 * de status + helpers de SLA (lógica pura/declarativa). Deliberadamente NO
 * incluye `./actions`, `./crud`, `./notifications` ni `./testing` — cada
 * uno es un subpath separado con su propio costo de dependencias (Next,
 * `@modulos/crud-kit`/`@supabase/supabase-js`, `@modulos/notifications`
 * opcional) — ver README §"Estructura" y `tsup.config.ts`.
 */
export type {
  TicketChannel,
  TicketPriority,
  TicketStatus,
  TicketRequester,
  TicketCommentVisibility,
  TicketComment,
  Ticket,
  CreateTicketInput,
  AssignTicketInput,
  AddTicketCommentInput,
  TicketFilter,
} from "./types.js";

export {
  ticketStatusMachine,
  REOPEN_WINDOW_DAYS,
  type TicketState,
  type TicketStateResource,
  type TicketTransitionContext,
} from "./state-machine.js";

export {
  computeSlaDueDates,
  isFirstResponseBreached,
  isResolutionBreached,
  DEFAULT_SLA_POLICY,
  type SlaPolicy,
  type SlaTargetMinutes,
  type SlaDueDates,
} from "./sla.js";
