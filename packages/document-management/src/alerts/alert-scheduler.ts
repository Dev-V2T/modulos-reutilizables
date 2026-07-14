import type { Document, IsoDateTime, RenewalAlert } from "../types.js";
import type { AlertDispatcher, AlertStore, RenewalAlertRule } from "./types.js";

/**
 * Pura, implementada: `sendAt` es `expiresAt - offsetDays`. Separada de
 * `buildAlertsForDocument()` para poder testearla sola y para reusarla
 * cuando un documento se renueva (recalcular `sendAt` de sus alertas
 * `pending` a partir del `expiresAt` nuevo — ver
 * `core/document-service.ts`, método `renew()`).
 */
export function computeAlertSendAt(expiresAt: IsoDateTime, offsetDays: number): IsoDateTime {
  const sendAtMs = new Date(expiresAt).getTime() - offsetDays * 24 * 60 * 60 * 1000;
  return new Date(sendAtMs).toISOString();
}

/**
 * Pura, implementada: arma las `RenewalAlert` (sin `id`, lo asigna el store
 * al insertar) que corresponden a un documento según sus reglas
 * configuradas (ej. "30 días antes por email" + "1 día antes por SMS").
 * Devuelve un array vacío si `document.expiresAt` es `null`/`undefined` —
 * un documento sin vencimiento no tiene alertas que generar. No inserta
 * nada — eso es responsabilidad del `AlertStore`.
 */
export function buildAlertsForDocument(
  document: Pick<Document, "id" | "expiresAt">,
  rules: RenewalAlertRule[]
): Array<Omit<RenewalAlert, "id">> {
  if (!document.expiresAt) return [];

  const expiresAt = document.expiresAt;
  return rules.map((rule) => ({
    documentId: document.id,
    offsetDays: rule.offsetDays,
    sendAt: computeAlertSendAt(expiresAt, rule.offsetDays),
    channel: rule.channel,
    templateId: rule.templateId,
    status: "pending",
  }));
}

/**
 * Pura, implementada: filtra las alertas efectivamente vencidas. Separada
 * de `dispatchDueAlerts()` para poder testearla sin mocks de
 * store/dispatcher.
 */
export function selectDueAlerts(alerts: RenewalAlert[], now: Date): RenewalAlert[] {
  const nowMs = now.getTime();
  return alerts.filter((a) => a.status === "pending" && new Date(a.sendAt).getTime() <= nowMs);
}

/**
 * STUB — diseño fijado, implementación pendiente. Pensado para ser
 * invocado desde un cron/worker EXTERNO (Supabase Edge Function con
 * `pg_cron`, Vercel Cron, Inngest, etc.) — este paquete no incluye ningún
 * scheduler propio, mismo límite que documentan `@modulos/notifications` y
 * `@modulos/scheduling/reminders` sobre no incluir cola de trabajos.
 * Algoritmo previsto (idéntico en forma a
 * `dispatchDueReminders()` de `@modulos/scheduling`):
 *
 * 1. `store.listDue(new Date())` (el store ya filtra `status: "pending"` +
 *    `sendAt <= now`, idealmente con `SELECT ... FOR UPDATE SKIP LOCKED`
 *    del lado SQL si corren múltiples workers en paralelo — ver
 *    `sql/schema.sql`).
 * 2. Por cada alerta, cargar su `Document` y llamar a
 *    `dispatcher.dispatch(alert, document)`.
 * 3. Si el `Result` es `ok`, `store.markSent(alert.id)`; si es `err`,
 *    `store.markFailed(alert.id, result.error.message)` — SIN reintento
 *    automático acá: una alerta fallida se reintenta en la PRÓXIMA corrida
 *    del cron si sigue `pending`.
 * 4. Nunca lanzar por una sola alerta fallida: acumular resultados y seguir
 *    con el resto de la tanda.
 */
export async function dispatchDueAlerts(_deps: {
  store: AlertStore;
  dispatcher: AlertDispatcher;
}): Promise<{ sent: number; failed: number }> {
  throw new Error(
    "dispatchDueAlerts() no implementado — ver comentario de diseño en alert-scheduler.ts"
  );
}
