import type { Appointment, Reminder } from "../types.js";
import type { Result } from "../result.js";

/**
 * Costura de despacho — este paquete calcula CUÁNDO corresponde recordar
 * (`sendAt`), no CÓMO enviar el mensaje. Deliberadamente NO depende en
 * runtime de `@modulos/notifications` (no está ni en `dependencies` ni en
 * `peerDependencies` de este paquete) — ver README §"Decisiones y
 * supuestos". Un módulo consumidor típico implementa este dispatcher
 * llamando a `notificationService.enviar(reminder.templateId, ...)`.
 */
export interface ReminderDispatcher {
  dispatch(reminder: Reminder, appointment: Appointment): Promise<Result<void>>;
}

/** Costura de persistencia de recordatorios, mismo criterio que
 * `AppointmentStore` en `core/appointment-service.ts`. */
export interface ReminderStore {
  /** Debe traer recordatorios `status: "pending"` con `sendAt <= now`. */
  listDue(now: Date): Promise<Reminder[]>;
  markSent(id: string): Promise<void>;
  markFailed(id: string, reason: string): Promise<void>;
  cancelForAppointment(appointmentId: string): Promise<void>;
}

export interface ReminderRule {
  channel: Reminder["channel"];
  offsetMinutesBeforeStart: number;
  templateId: string;
}
