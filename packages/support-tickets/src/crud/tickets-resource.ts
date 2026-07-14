import { z } from "zod";
import type { SortPreset } from "@modulos/crud-kit";
import { createCrudResource } from "@modulos/crud-kit";
import type { CrudResourceConfig } from "@modulos/crud-kit";

/**
 * Schema de creación. Refleja `CreateTicketInput` de `../types.js` (no se
 * importa el tipo directamente porque Zod es la fuente de verdad del lado
 * del borde HTTP — mismo criterio que el resto del ecosistema: el tipo TS
 * se infiere DE acá, no al revés).
 *
 * Notar qué campos NO están: `status` (siempre nace en `"new"`, ver
 * `ticketStatusMachine.initial`) y `assigneeId` (la asignación inicial pasa
 * SIEMPRE por `createAssignTicketAction`, nunca por creación directa —
 * evita que un ticket nazca ya "asignado" sin pasar por la transición
 * `assign` y su guard).
 */
export const createTicketSchema = z.strictObject({
  channel: z.enum(["internal", "customer"]),
  subject: z.string().min(1).max(300),
  description: z.string().min(1).max(20_000),
  priority: z.enum(["urgent", "high", "medium", "low"]).default("medium"),
  category: z.string().min(1).max(100).optional(),
  tags: z.array(z.string().min(1).max(50)).max(20).default([]),
  requester: z.strictObject({
    subjectId: z.uuid().nullable(),
    displayName: z.string().min(1).max(200),
    email: z.email().nullable(),
  }),
  teamId: z.uuid().optional(),
  orgId: z.uuid().optional(),
});

/**
 * Schema de actualización genérica. Deliberadamente acotado a campos que NO
 * requieren autorización/guard más allá del RBAC/ABAC base de
 * `"tickets:update"` — `status` y `assigneeId` están fuera a propósito
 * (viven en `../actions/change-status.js` y `../actions/assign-ticket.js`,
 * cada uno con su propia `action` de `security-core` y, en el caso de
 * status, con el guard de `ticketStatusMachine`). Si `createCrudResource`
 * aceptara `status`/`assigneeId` acá, un ticket podría "saltar" de `new` a
 * `closed` sin pasar nunca por una transición válida.
 */
export const updateTicketSchema = z.strictObject({
  id: z.uuid(),
  subject: z.string().min(1).max(300).optional(),
  description: z.string().min(1).max(20_000).optional(),
  priority: z.enum(["urgent", "high", "medium", "low"]).optional(),
  category: z.string().min(1).max(100).nullable().optional(),
  tags: z.array(z.string().min(1).max(50)).max(20).optional(),
  teamId: z.uuid().nullable().optional(),
});

export const ticketFilterSchema = z.strictObject({
  status: z.enum(["new", "open", "in_progress", "waiting_on_requester", "on_hold", "resolved", "closed", "cancelled"]).optional(),
  priority: z.enum(["urgent", "high", "medium", "low"]).optional(),
  channel: z.enum(["internal", "customer"]).optional(),
  assigneeId: z.uuid().optional(),
  teamId: z.uuid().optional(),
  orgId: z.uuid().optional(),
});

export type TicketCreateSchema = z.infer<typeof createTicketSchema>;
export type TicketUpdateSchema = z.infer<typeof updateTicketSchema>;
export type TicketFilterSchema = z.infer<typeof ticketFilterSchema>;

/** Presets de orden por defecto — un proyecto consumidor puede pasar los suyos y sobrescribir esto. */
export const defaultTicketSortPresets: Record<string, SortPreset> = {
  newest: { column: "created_at", dir: "desc", cursorKey: ["created_at", "id"] },
  oldest: { column: "created_at", dir: "asc", cursorKey: ["created_at", "id"] },
  priority: { column: "priority", dir: "desc", cursorKey: ["priority", "id"] },
  sla_resolution_due: { column: "sla_resolution_due_at", dir: "asc", cursorKey: ["sla_resolution_due_at", "id"] },
};

/**
 * Columnas del DTO por defecto — explícitas a propósito (nunca `"*"`, ver
 * `crud-kit`). Un proyecto consumidor con columnas adicionales propias debe
 * pasar su propia lista completa (`dto` no se mergea, se reemplaza).
 */
export const defaultTicketDtoColumns = [
  "id",
  "org_id",
  "channel",
  "subject",
  "description",
  "status",
  "priority",
  "category",
  "tags",
  "requester",
  "assignee_id",
  "team_id",
  "sla_first_response_due_at",
  "sla_resolution_due_at",
  "first_responded_at",
  "resolved_at",
  "closed_at",
  "created_at",
  "updated_at",
] as const;

/**
 * Config que el proyecto consumidor SÍ debe completar: todo lo que depende
 * del schema Postgres real y de cómo se obtiene el cliente Supabase de la
 * request. `createTicketsCrudResource` no puede rellenar esto de forma
 * segura por defecto (ver `crud-kit`, por qué `loadResource`/`applyFilter`
 * son siempre código del módulo, revisado en PR).
 */
export type TicketsCrudResourceConfig = Pick<
  CrudResourceConfig<TicketCreateSchema, TicketUpdateSchema, TicketFilterSchema, unknown, unknown>,
  "table" | "getSupabase" | "loadResource" | "applyFilter" | "audit" | "deps"
> &
  Partial<
    Pick<
      CrudResourceConfig<TicketCreateSchema, TicketUpdateSchema, TicketFilterSchema, unknown, unknown>,
      "dto" | "resourceColumns" | "sortPresets" | "defaultSort" | "pageSize"
    >
  >;

/**
 * Factory de conveniencia sobre `createCrudResource()` de `@modulos/crud-kit`
 * para el recurso `"tickets"` de create/get/list/update/remove (SOLO
 * campos "planos" — status/asignación quedan en `../actions/`, ver arriba).
 * Aplica los defaults de esquema/columnas/orden de este archivo y permite
 * que el consumidor los sobrescriba.
 *
 * STUB: no llama a `createCrudResource` con una config 100% cerrada porque
 * `loadResource`/`applyFilter`/`getSupabase`/`table` son irreductiblemente
 * específicos del proyecto — quedan requeridos en `TicketsCrudResourceConfig`
 * y este factory solo los reenvía. Ver README §"Decisiones y supuestos"
 * sobre por qué NO se incluye `remove` habilitado por defecto (soft-delete
 * vs. hard-delete de tickets es una decisión de producto del consumidor).
 */
export function createTicketsCrudResource(config: TicketsCrudResourceConfig) {
  // Se tipa `resourceConfig` explícitamente y se lo pasa SIN type args
  // propios a `createCrudResource(...)`: dejamos que TS infiera los 5
  // genéricos de la función a partir de esta forma estructural, en vez de
  // repetirlos a mano en una segunda lista (la lista de type params
  // declarada por `createCrudResource` no está en el mismo orden que la de
  // `CrudResourceConfig`, así que repetirla a mano invitaría a un desorden
  // silencioso).
  const resourceConfig: CrudResourceConfig<TicketCreateSchema, TicketUpdateSchema, TicketFilterSchema, unknown, unknown> = {
    resource: "tickets",
    table: config.table,
    dto: config.dto ?? defaultTicketDtoColumns,
    resourceColumns: config.resourceColumns ?? ["id", "status", "assignee_id", "closed_at"],
    schemas: {
      create: createTicketSchema,
      update: updateTicketSchema,
      filter: ticketFilterSchema,
    },
    sortPresets: config.sortPresets ?? defaultTicketSortPresets,
    defaultSort: config.defaultSort ?? "newest",
    pageSize: config.pageSize,
    getSupabase: config.getSupabase,
    loadResource: config.loadResource,
    applyFilter: config.applyFilter,
    audit: config.audit,
    deps: config.deps,
  };
  return createCrudResource(resourceConfig);
}
