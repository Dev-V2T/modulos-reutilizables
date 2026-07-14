/**
 * Tipos públicos de `support-tickets`. Ver README §"Decisiones y supuestos"
 * para el razonamiento detrás de cada elección de modelo (por qué estos
 * estados y no otros, por qué la prioridad no es numérica P1-P5, etc.).
 *
 * Este paquete es agnóstico de UI y de motor de persistencia: no importa
 * `@supabase/supabase-js` en este archivo. La forma real de la fila
 * Postgres/Supabase es responsabilidad del proyecto consumidor (ver
 * `src/crud/tickets-resource.ts`); acá solo se define el contrato TS.
 */

/**
 * Origen del ticket. Determina, entre otras cosas, si `requester` es
 * necesariamente un `Subject` interno (empleado) o puede ser un contacto
 * externo sin cuenta en el sistema (cliente final que escribe por mail/
 * formulario público).
 *
 * - `internal`: soporte interno (ej. IT/RRHH atendiendo a un empleado).
 * - `customer`: soporte de cara al cliente final de la empresa.
 */
export type TicketChannel = "internal" | "customer";

/**
 * Prioridad del ticket. Se usa la escala nominal
 * `urgent | high | medium | low` (estilo Zendesk/Freshdesk) en vez de una
 * escala numérica `P1..P5` (estilo ITIL) — ver README, decisión de diseño:
 * es la convención más común en herramientas de soporte SaaS orientadas a
 * PyMEs (el contexto declarado del stack), y evita la ambigüedad de "P1 es
 * el más urgente o el menos" que sí existe entre distintas herramientas
 * ITIL. Un consumidor que de verdad necesite P1-P5 puede mapear 1:1 sobre
 * este mismo tipo en su propia UI.
 */
export type TicketPriority = "urgent" | "high" | "medium" | "low";

/**
 * Estado del ticket. Ver `state-machine.ts` para las transiciones válidas
 * entre estos valores — este tipo es SOLO la unión de estados posibles;
 * cuáles transiciones existen entre ellos vive exclusivamente en
 * `ticketStatusMachine` (nunca duplicado acá).
 */
export type TicketStatus =
  | "new"
  | "open"
  | "in_progress"
  | "waiting_on_requester"
  | "on_hold"
  | "resolved"
  | "closed"
  | "cancelled";

/** Quién reportó el ticket. */
export interface TicketRequester {
  /**
   * `Subject.id` de `@modulos/security-core` si el requester tiene cuenta
   * en el sistema (empleado, o cliente con portal). `null` para un contacto
   * externo sin cuenta (ej. un ticket creado a partir de un email entrante
   * a un buzón de soporte) — ver README, decisión de diseño.
   */
  readonly subjectId: string | null;
  readonly displayName: string;
  readonly email: string | null;
}

/**
 * Visibilidad de un comentario/respuesta:
 * - `public`: visible para el requester (respuesta real al cliente/empleado).
 * - `internal`: nota interna del equipo de soporte, nunca debe exponerse
 *   al requester si `Ticket.channel === "customer"`. Para `channel ===
 *   "internal"` la distinción sigue existiendo (ej. una nota entre agentes
 *   de IT que el empleado que reportó el problema no debería ver), aunque
 *   el riesgo de fuga sea menor.
 */
export type TicketCommentVisibility = "public" | "internal";

export interface TicketComment {
  readonly id: string;
  readonly ticketId: string;
  /** `Subject.id` del autor del comentario (siempre un usuario autenticado del sistema, agente o requester con cuenta). */
  readonly authorId: string;
  readonly visibility: TicketCommentVisibility;
  readonly body: string;
  readonly createdAt: Date;
}

/**
 * Entidad principal. Todos los campos son de solo lectura desde el punto de
 * vista de este paquete: las mutaciones pasan siempre por una acción
 * (`src/actions/`) o por `createTicketsCrudResource()` (`src/crud/`), nunca
 * por asignar directamente sobre un objeto `Ticket`.
 */
export interface Ticket {
  readonly id: string;
  /**
   * Scoping multi-tenant opcional (ej. organización/empresa dueña del
   * ticket). `@modulos/security-core` no tiene un concepto propio de
   * organización (`Subject` no trae `orgId`, ver su README) — por lo tanto
   * este campo es 100% responsabilidad del consumidor: se filtra vía RLS de
   * Postgres y/o una `PolicyFn` ABAC registrada contra este mismo campo,
   * igual que `ownerId` en cualquier otro recurso del ecosistema. `null` si
   * el proyecto consumidor no es multi-tenant.
   */
  readonly orgId: string | null;
  readonly channel: TicketChannel;
  readonly subject: string;
  readonly description: string;
  readonly status: TicketStatus;
  readonly priority: TicketPriority;
  /** Taxonomía libre del consumidor (ej. "facturacion", "hardware", "bug"). No validada por este paquete. */
  readonly category: string | null;
  readonly tags: readonly string[];
  readonly requester: TicketRequester;
  /** `Subject.id` del responsable actual. `null` = sin asignar (solo posible en estado `new`, ver guard de la transición `assign`). */
  readonly assigneeId: string | null;
  /** Cola/equipo opcional al que pertenece el ticket, previo o independiente de la asignación a una persona. */
  readonly teamId: string | null;
  readonly slaFirstResponseDueAt: Date | null;
  readonly slaResolutionDueAt: Date | null;
  readonly firstRespondedAt: Date | null;
  readonly resolvedAt: Date | null;
  readonly closedAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** Input para crear un ticket. `status` NUNCA es parte del input: siempre nace en `ticketStatusMachine.initial` ("new"). */
export interface CreateTicketInput {
  readonly channel: TicketChannel;
  readonly subject: string;
  readonly description: string;
  readonly priority?: TicketPriority;
  readonly category?: string;
  readonly tags?: readonly string[];
  readonly requester: TicketRequester;
  readonly teamId?: string;
  readonly orgId?: string;
}

/** Input para (re)asignar un ticket a un responsable. Ver `src/actions/assign-ticket.ts`. */
export interface AssignTicketInput {
  readonly ticketId: string;
  readonly assigneeId: string;
}

/** Input para agregar un comentario/nota. Ver `src/actions/add-comment.ts`. */
export interface AddTicketCommentInput {
  readonly ticketId: string;
  readonly body: string;
  readonly visibility: TicketCommentVisibility;
}

/** Filtro tipado sugerido para listar tickets vía `@modulos/crud-kit`. Ver `src/crud/tickets-resource.ts`. */
export interface TicketFilter {
  readonly status?: TicketStatus;
  readonly priority?: TicketPriority;
  readonly channel?: TicketChannel;
  readonly assigneeId?: string;
  readonly teamId?: string;
  readonly orgId?: string;
}
