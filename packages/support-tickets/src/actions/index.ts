/**
 * Barrel de `@modulos/support-tickets/actions`: factories de Server Actions
 * construidas sobre `authedAction()`/`createTransitionAction()`. Subpath
 * separado del root porque, a diferencia de `types.ts`/`state-machine.ts`/
 * `sla.ts` (datos + lógica pura), este módulo asume un runtime de
 * Server Actions (Next.js App Router) — mismo criterio de segmentación que
 * `security-core` (`/actions` vs. raíz).
 */
export {
  createAssignTicketAction,
  assignTicketInputSchema,
  type AssignTicketInput,
  type AssignableTicketResource,
  type AssignTicketDeps,
} from "./assign-ticket.js";

export {
  createChangeTicketStatusAction,
  changeTicketStatusInputSchema,
  type ChangeTicketStatusInput,
  type ChangeableTicketResource,
  type ChangeTicketStatusDeps,
} from "./change-status.js";

export {
  createAddTicketCommentAction,
  addTicketCommentInputSchema,
  type AddTicketCommentInput,
  type CommentableTicketResource,
  type AddTicketCommentDeps,
} from "./add-comment.js";
