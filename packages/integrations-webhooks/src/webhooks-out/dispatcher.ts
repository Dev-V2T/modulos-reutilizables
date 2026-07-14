import type { AuditSink } from "@modulos/security-core/audit";
import type { WebhookEventPayload } from "../types.js";
import type { WebhookSubscriptionStore } from "./subscription-store.js";
import type { WebhookDeliveryStore } from "./delivery-store.js";

export interface WebhookDispatcherConfig {
  subscriptionStore: WebhookSubscriptionStore;
  deliveryStore: WebhookDeliveryStore;
  auditSink: AuditSink;
  /** Inyectable para tests (fetch real por defecto). No usar node-fetch/axios: Node 20 ya trae `fetch` global. */
  fetchImpl?: typeof fetch;
  maxAttempts?: number;
  /** Timeout por intento de entrega, en ms. Un endpoint de cliente lento nunca debe bloquear el dispatcher. */
  timeoutMs?: number;
}

export interface WebhookDispatcher {
  /**
   * Encola/despacha un evento hacia todas las suscripciones activas del
   * tenant que matcheen `event.type`.
   */
  dispatch(event: WebhookEventPayload): Promise<void>;
}

/**
 * STUB — orquestador de entregas salientes. Implementación real pendiente
 * (fuera del alcance de este esqueleto; ver README §"Alcance de este
 * esqueleto"). Comportamiento previsto, paso a paso:
 *
 * 1. `subscriptionStore.findActiveByEventType(event.tenantId, event.type)`.
 * 2. Para cada suscripción: `JSON.stringify(event)` UNA sola vez (el mismo
 *    string firmado debe ser el mismo string enviado — nunca re-serializar
 *    entre firmar y enviar, o la firma no coincidiría en el body real).
 * 3. `signOutgoingPayload(rawPayload, subscription.secret)` → header
 *    `Webhook-Signature`.
 * 4. POST a `subscription.url` con ese header + `Content-Type:
 *    application/json`, con `AbortSignal.timeout(timeoutMs)`.
 * 5. Clasificar la respuesta con `isRetryableHttpStatus()`: éxito (2xx) →
 *    `deliveryStore.insert(status: "succeeded")`; fallo reintentable →
 *    `deliveryStore.insert(status: "failed", nextRetryAt: now +
 *    computeBackoffMs(attempt))`; fallo no reintentable → `status:
 *    "failed"` sin `nextRetryAt` (no se reintenta nunca).
 * 6. Tras `maxAttempts` (default 5) agotados en fallos reintentables →
 *    `status: "exhausted"` y auditar (`action: "webhook.delivery.exhausted"`)
 *    para que el operador humano pueda intervenir (ej. pausar la
 *    suscripción, avisar al cliente que su endpoint está caído).
 * 7. Cada intento (éxito o fallo) se audita vía `auditSink`, sin bloquear
 *    el resultado del dispatch (mismo criterio fire-and-forget que
 *    `authedAction()` en security-core).
 *
 * El re-procesamiento de entregas vencidas (`deliveryStore.findDueForRetry`)
 * requiere un disparador externo (cron/worker de cola) — este paquete
 * DELIBERADAMENTE no incluye esa infraestructura, igual que
 * `@modulos/notifications` no incluye una cola de trabajos (ver su README,
 * "Investigación previa", punto 3): es responsabilidad de la app
 * consumidora invocar un método de re-drenado desde su propio scheduler.
 */
export function createWebhookDispatcher(_config: WebhookDispatcherConfig): WebhookDispatcher {
  return {
    dispatch(_event: WebhookEventPayload): Promise<void> {
      throw new Error(
        "createWebhookDispatcher().dispatch: no implementado en este esqueleto (ver README, §Alcance de este esqueleto)."
      );
    },
  };
}
