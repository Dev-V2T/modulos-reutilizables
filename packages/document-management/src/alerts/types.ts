import type { Document, RenewalAlert } from "../types.js";
import type { Result } from "../result.js";

/**
 * Costura de despacho — este paquete calcula CUÁNDO corresponde alertar
 * (`sendAt`), no CÓMO enviar el mensaje. Deliberadamente NO depende en
 * runtime de `@modulos/notifications` (no está en `dependencies` ni en
 * `peerDependencies`) — mismo criterio que `ReminderDispatcher` en
 * `@modulos/scheduling` (ver su README, decisión 6). Un módulo consumidor
 * típico implementa este dispatcher llamando a
 * `notificationService.enviar(alert.templateId, ...)`.
 */
export interface AlertDispatcher {
  dispatch(alert: RenewalAlert, document: Document): Promise<Result<void>>;
}

/** Costura de persistencia de alertas, mismo criterio que `ReminderStore`
 * en `@modulos/scheduling/src/reminders/types.ts`. */
export interface AlertStore {
  /** Debe traer alertas `status: "pending"` con `sendAt <= now`. */
  listDue(now: Date): Promise<RenewalAlert[]>;
  markSent(id: string): Promise<void>;
  markFailed(id: string, reason: string): Promise<void>;
  /** Invocado al renovar (`DocumentService.renew()`) o archivar un
   * documento — cancela cualquier alerta `pending` que ya no corresponda. */
  cancelForDocument(documentId: string): Promise<void>;
}

export interface RenewalAlertRule {
  offsetDays: number;
  channel: RenewalAlert["channel"];
  templateId: string;
}
