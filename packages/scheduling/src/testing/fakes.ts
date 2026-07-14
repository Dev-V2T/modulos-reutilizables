import type { TeamResolver } from "../visibility/types.js";
import type { ReminderDispatcher, ReminderStore } from "../reminders/types.js";
import type { Appointment, Reminder } from "../types.js";
import type { Result } from "../result.js";
import { ok } from "../result.js";

/**
 * `TeamResolver` fake para tests: `managed` es un mapa fijo
 * `managerId -> ownerId[]` provisto por el test, sin ningún I/O real. Mismo
 * espíritu que `createFakeSubject` de `@modulos/security-core/testing`.
 */
export function createFakeTeamResolver(managed: Record<string, string[]>): TeamResolver {
  return {
    async resolveManagedOwnerIds(subject) {
      return managed[subject.id] ?? [];
    },
  };
}

/** `ReminderDispatcher` fake: registra cada `dispatch()` en memoria en vez de
 * llamar a un proveedor real (`@modulos/notifications` u otro). */
export interface InMemoryDispatcher {
  dispatcher: ReminderDispatcher;
  dispatched: Array<{ reminder: Reminder; appointment: Appointment }>;
}

export function createInMemoryDispatcher(): InMemoryDispatcher {
  const dispatched: Array<{ reminder: Reminder; appointment: Appointment }> = [];
  const dispatcher: ReminderDispatcher = {
    async dispatch(reminder, appointment): Promise<Result<void>> {
      dispatched.push({ reminder, appointment });
      return ok(undefined);
    },
  };
  return { dispatcher, dispatched };
}

/**
 * `ReminderStore` en memoria — apto solo para tests unitarios de
 * `reminder-scheduler.ts`, NUNCA para producción (sin persistencia real, sin
 * `SELECT ... FOR UPDATE SKIP LOCKED`, no sobrevive un restart). Ver README,
 * "Limitaciones conocidas".
 */
export function createInMemoryReminderStore(initial: Reminder[] = []): ReminderStore {
  const reminders = [...initial];
  return {
    async listDue(now) {
      return reminders.filter((r) => r.status === "pending" && new Date(r.sendAt) <= now);
    },
    async markSent(id) {
      const r = reminders.find((x) => x.id === id);
      if (r) r.status = "sent";
    },
    async markFailed(id) {
      const r = reminders.find((x) => x.id === id);
      if (r) r.status = "failed";
    },
    async cancelForAppointment(appointmentId) {
      for (const r of reminders) {
        if (r.appointmentId === appointmentId && r.status === "pending") r.status = "cancelled";
      }
    },
  };
}
