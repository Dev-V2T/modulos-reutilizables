/**
 * Barrel de `@modulos/support-tickets/crud`: factory sobre
 * `createCrudResource()` de `@modulos/crud-kit` para los campos "planos"
 * de un ticket (create/get/list/update — sin `status` ni `assigneeId`, que
 * viven en `@modulos/support-tickets/actions`). Subpath separado porque
 * arrastra `@modulos/crud-kit`/`@supabase/supabase-js`, no necesarios para
 * quien solo consume tipos o la máquina de estados.
 */
export {
  createTicketsCrudResource,
  createTicketSchema,
  updateTicketSchema,
  ticketFilterSchema,
  defaultTicketSortPresets,
  defaultTicketDtoColumns,
  type TicketCreateSchema,
  type TicketUpdateSchema,
  type TicketFilterSchema,
  type TicketsCrudResourceConfig,
} from "./tickets-resource.js";
