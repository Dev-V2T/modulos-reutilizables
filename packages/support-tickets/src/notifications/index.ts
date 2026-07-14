import type { NotificationService } from "@modulos/notifications";
import type { Ticket, TicketComment } from "../types.js";

/**
 * Wiring OPCIONAL con `@modulos/notifications` (ver `peerDependenciesMeta`
 * en `package.json`: es el único peer marcado `optional`). Este paquete no
 * envía notificaciones por su cuenta desde `src/actions/` — un proyecto que
 * no use `@modulos/notifications` puede ignorar por completo este subpath
 * sin que `dist/actions`/`dist/crud` se vean afectados (subpaths
 * independientes, ver `tsup.config.ts`).
 *
 * Los nombres de plantilla (`"ticket-assigned"`, etc.) son una convención
 * sugerida, NO una que `@modulos/notifications` conozca de antemano: el
 * proyecto consumidor debe registrarlas explícitamente con
 * `registerTemplate()` antes de que estos hooks funcionen (ver README de
 * `notifications`). Este archivo es 100% wiring — ningún `render()` real.
 */
export interface TicketNotificationTemplates {
  /** Plantilla enviada al nuevo responsable cuando se le asigna un ticket. */
  assigned: string;
  /** Plantilla enviada al requester cuando el status del ticket cambia a algo visible para él. */
  statusChanged: string;
  /** Plantilla enviada al requester cuando hay un comentario `visibility: "public"` nuevo. */
  publicReply: string;
}

export interface TicketNotificationHooks {
  notifyAssigned(ticket: Ticket): Promise<void>;
  notifyStatusChanged(ticket: Ticket, previousStatus: Ticket["status"]): Promise<void>;
  notifyPublicReply(ticket: Ticket, comment: TicketComment): Promise<void>;
}

/**
 * Construye los hooks de notificación de eventos de ticket sobre un
 * `NotificationService` ya configurado (adapters, plantillas registradas)
 * por el proyecto consumidor.
 *
 * STUB: cada método debe resolver el/los `Destinatario` correctos (buscar
 * el email/teléfono del `assigneeId`/`requester` — este paquete no tiene
 * acceso a esa tabla de usuarios) y llamar `service.enviar(plantillaId,
 * destinatario, datos, opts)`. No implementado acá a propósito: depende
 * 100% de cómo el proyecto consumidor resuelve un `Subject.id`/`email` a un
 * destinatario notificable, algo que ni `security-core` ni este paquete
 * conocen.
 */
export function createTicketNotificationHooks(
  _service: NotificationService,
  _templates: TicketNotificationTemplates
): TicketNotificationHooks {
  return {
    async notifyAssigned(_ticket) {
      throw new Error("createTicketNotificationHooks().notifyAssigned: no implementado — ver comentario del stub.");
    },
    async notifyStatusChanged(_ticket, _previousStatus) {
      throw new Error(
        "createTicketNotificationHooks().notifyStatusChanged: no implementado — ver comentario del stub."
      );
    },
    async notifyPublicReply(_ticket, _comment) {
      throw new Error(
        "createTicketNotificationHooks().notifyPublicReply: no implementado — ver comentario del stub."
      );
    },
  };
}
