import "server-only";
import type { ZodType } from "zod";
import type { AuditSink } from "@modulos/security-core/audit";
import type { IncomingWebhookSourceStore } from "../webhooks-in/source-store.js";
import type { ReplayStore } from "../webhooks-in/replay-store.js";
import type { WebhookEventPayload } from "../types.js";

export interface IncomingWebhookRouteConfig<TData> {
  sourceStore: IncomingWebhookSourceStore;
  replayStore: ReplayStore;
  auditSink: AuditSink;
  /** Resuelve qué fuente firmó este request (ej. por un segmento de la URL: /api/webhooks/[sourceId]). */
  resolveSourceId: (request: Request) => string;
  /**
   * Valida `data` del evento ya parseado. Igual criterio que
   * `schema` en `authedAction()` de security-core: estricto por defecto
   * (`z.strictObject`), rechazando campos no declarados antes de que
   * `onEvent` los vea.
   */
  payloadSchema: ZodType<TData>;
  onEvent: (event: WebhookEventPayload<TData>, request: Request) => Promise<void>;
}

/**
 * STUB — wrapper para exponer un Next.js Route Handler que recibe webhooks
 * ENTRANTES de un cliente (ej. `app/api/webhooks/[sourceId]/route.ts`).
 * Implementación real pendiente. Comportamiento previsto:
 *
 * 1. Leer el body CRUDO con `await request.text()` — nunca
 *    `request.json()` antes de verificar la firma (ver
 *    `crypto/hmac-signature.ts`: cualquier re-serialización invalida el
 *    HMAC). Solo se parsea a JSON DESPUÉS de que la firma sea válida.
 * 2. `config.resolveSourceId(request)` → `sourceStore.findById(sourceId)`.
 *    Sin fuente encontrada → 404 (no reveles si el id existe con un 401
 *    distinto de un 404 — sería una fuga de información menor pero
 *    evitable).
 * 3. `verifyIncomingWebhook(rawBody, request.headers.get("webhook-signature"),
 *    source)` → inválida → 401.
 * 4. Parsear `rawBody` a JSON y validar `data` con `config.payloadSchema`
 *    (Zod) — este paquete no impone el shape de `data`, solo exige que la
 *    app consumidora lo declare explícitamente. Falla de validación → 400.
 * 5. `replayStore.hasSeen(source.id, event.id)` → true → responder 200
 *    igual (NUNCA error: el emisor reintentará indefinidamente un webhook
 *    al que le respondemos error, incluso si ya lo procesamos) pero sin
 *    llamar a `config.onEvent` de nuevo. `markSeen()` inmediatamente
 *    después de aceptar un evento nuevo, con TTL >= tolerancia de firma.
 * 6. `config.onEvent(event, request)` — lógica de negocio de la app
 *    consumidora (crear/actualizar una entidad, encolar un job, etc.).
 * 7. Auditar SIEMPRE (éxito o rechazo) con `action:
 *    "webhook.incoming.received"`, `actorId: "source:" + source.id` —
 *    nunca con el body completo en `metadata` (puede traer PII de negocio
 *    del cliente).
 */
export function createIncomingWebhookRoute<TData>(
  _config: IncomingWebhookRouteConfig<TData>
): (request: Request) => Promise<Response> {
  return async (_request: Request): Promise<Response> => {
    throw new Error(
      "createIncomingWebhookRoute: no implementado en este esqueleto (ver README, §Alcance de este esqueleto)."
    );
  };
}
