import type { Ticket, TicketComment, TicketRequester } from "../types.js";

/**
 * Fakes de datos para tests de proyectos consumidores — NUNCA reexportado
 * desde el barrel raíz (`src/index.ts`), mismo criterio que
 * `@modulos/security-core/testing`: evita que un helper de test termine
 * arrastrado por accidente a un build de producción.
 */

let counter = 0;
function nextId(prefix: string): string {
  counter += 1;
  return `${prefix}-${counter.toString().padStart(4, "0")}`;
}

const DEFAULT_REQUESTER: TicketRequester = {
  subjectId: null,
  displayName: "Requester de prueba",
  email: "requester@example.test",
};

/**
 * Crea un `Ticket` completo con defaults razonables ("new", prioridad
 * media, sin asignar), sobreescribible campo a campo. Pensado para tests
 * unitarios de lógica del proyecto consumidor (ej. un `persist()` de
 * `createChangeTicketStatusAction`) sin tener que armar el objeto entero a
 * mano en cada test.
 */
export function createFakeTicket(overrides: Partial<Ticket> = {}): Ticket {
  const now = new Date();
  return {
    id: nextId("ticket"),
    orgId: null,
    channel: "customer",
    subject: "Ticket de prueba",
    description: "Descripción de prueba.",
    status: "new",
    priority: "medium",
    category: null,
    tags: [],
    requester: DEFAULT_REQUESTER,
    assigneeId: null,
    teamId: null,
    slaFirstResponseDueAt: null,
    slaResolutionDueAt: null,
    firstRespondedAt: null,
    resolvedAt: null,
    closedAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

/** Análogo a `createFakeTicket` para un comentario suelto. */
export function createFakeTicketComment(overrides: Partial<TicketComment> = {}): TicketComment {
  return {
    id: nextId("comment"),
    ticketId: nextId("ticket"),
    authorId: nextId("subject"),
    visibility: "public",
    body: "Comentario de prueba.",
    createdAt: new Date(),
    ...overrides,
  };
}
