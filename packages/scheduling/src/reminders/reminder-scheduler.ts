import type { Appointment, IsoDateTime, Reminder } from "../types.js";
import type { ReminderDispatcher, ReminderRule, ReminderStore } from "./types.js";

/**
 * Pura, implementada: `sendAt` es simplemente `startsAt - offsetMinutes`.
 * Separada de `buildRemindersForAppointment()` para poder testearla sola y
 * para reusarla cuando un turno se reagenda (recalcular `sendAt` de sus
 * recordatorios `pending` sin tocar `channel`/`templateId`).
 */
export function computeReminderSendAt(startsAt: IsoDateTime, offsetMinutesBeforeStart: number): IsoDateTime {
  const sendAtMs = new Date(startsAt).getTime() - offsetMinutesBeforeStart * 60_000;
  return new Date(sendAtMs).toISOString();
}

/**
 * Pura, implementada: arma los `Reminder` (sin `id`, lo asigna el store al
 * insertar) que corresponden a un turno según las reglas configuradas por el
 * proyecto consumidor (ej. "24h antes por email" + "1h antes por SMS"). No
 * inserta nada — eso es responsabilidad del `ReminderStore`.
 */
export function buildRemindersForAppointment(
  appointment: Pick<Appointment, "id" | "startsAt">,
  rules: ReminderRule[]
): Array<Omit<Reminder, "id">> {
  return rules.map((rule) => ({
    appointmentId: appointment.id,
    channel: rule.channel,
    offsetMinutesBeforeStart: rule.offsetMinutesBeforeStart,
    sendAt: computeReminderSendAt(appointment.startsAt, rule.offsetMinutesBeforeStart),
    templateId: rule.templateId,
    status: "pending",
  }));
}

/**
 * Pura, implementada: filtra los recordatorios efectivamente vencidos.
 * Separada de `dispatchDueReminders()` para poder testearla sin mocks de
 * store/dispatcher.
 */
export function selectDueReminders(reminders: Reminder[], now: Date): Reminder[] {
  const nowMs = now.getTime();
  return reminders.filter((r) => r.status === "pending" && new Date(r.sendAt).getTime() <= nowMs);
}

/**
 * STUB — diseño fijado, implementación pendiente. Pensado para ser invocado
 * desde un cron/worker EXTERNO (Supabase Edge Function con `pg_cron`,
 * Vercel Cron, Inngest, etc.) — este paquete no incluye ningún scheduler
 * propio, mismo límite que documenta `@modulos/notifications` sobre no
 * incluir cola de trabajos. Algoritmo previsto:
 *
 * 1. `store.listDue(new Date())` (el store ya filtra `status: "pending"` +
 *    `sendAt <= now`, potencialmente con `SELECT ... FOR UPDATE SKIP
 *    LOCKED` del lado SQL si corren múltiples workers en paralelo — este
 *    paquete no impone esa mecánica, la sugiere en `sql/schema.sql`).
 * 2. Por cada recordatorio, cargar su `Appointment` (o recibirlo ya
 *    resuelto vía join, decisión del store) y llamar a
 *    `dispatcher.dispatch(reminder, appointment)`.
 * 3. Si el `Result` es `ok`, `store.markSent(reminder.id)`; si es `err`,
 *    `store.markFailed(reminder.id, result.error.message)` — SIN reintento
 *    automático acá (a diferencia de `withRetry()` en `notifications`): un
 *    recordatorio fallido se reintenta en la PRÓXIMA corrida del cron si
 *    sigue `pending`/se reprograma explícitamente, no dentro de esta misma
 *    invocación.
 * 4. Nunca lanzar por un solo recordatorio fallido: acumular resultados y
 *    seguir con el resto de la tanda.
 */
export async function dispatchDueReminders(_deps: {
  store: ReminderStore;
  dispatcher: ReminderDispatcher;
}): Promise<{ sent: number; failed: number }> {
  throw new Error(
    "dispatchDueReminders() no implementado — ver comentario de diseño en reminder-scheduler.ts"
  );
}
