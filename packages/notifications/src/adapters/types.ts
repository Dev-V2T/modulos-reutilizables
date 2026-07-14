import type { Channel } from "../types.js";
import type { Destinatario } from "../types.js";
import type { RenderedContent } from "../templates/types.js";

export interface AdapterSendInput {
  destinatario: Destinatario;
  content: RenderedContent;
  /** Se reenvía tal cual al proveedor si este soporta deduplicación nativa
   * (ej. el header `Idempotency-Key` de Resend). El core YA deduplica antes
   * de llegar acá (ver `core/notification-service.ts`); pasarla al proveedor
   * es una segunda capa de defensa, no la única. */
  idempotencyKey?: string;
  metadata?: Record<string, unknown>;
}

export interface AdapterSendResult {
  /** Id asignado por el proveedor (ej. el `id` de email que devuelve Resend). */
  providerId?: string;
  status: "sent" | "queued";
}

/**
 * Contrato único que debe implementar cualquier adapter de canal (email, SMS,
 * push, o uno nuevo). El core (`createNotificationService`) solo conoce esta
 * interfaz — nunca un SDK de proveedor concreto — así que agregar un
 * proveedor nuevo (Twilio para SMS, FCM/APNs/Expo para push, un segundo
 * proveedor de email) es 100% aditivo: implementar `NotificationAdapter` y
 * pasarlo en `adapters: [...]` al construir el servicio.
 */
export interface NotificationAdapter {
  readonly channel: Channel;
  send(input: AdapterSendInput): Promise<AdapterSendResult>;
}

/**
 * Error que debe lanzar un adapter cuando el envío falla. `retryable` es la
 * señal que el core usa para decidir si reintentar (ver `core/retry.ts`):
 * true para fallas transitorias del proveedor (429, 5xx, timeout de red),
 * false para errores de programación/config (401, 400/422 de validación,
 * destinatario sin el campo que ese canal necesita). Nunca reintentar un 4xx
 * de validación evita amplificar un error de configuración en varios
 * intentos idénticos.
 */
export class NotificationSendError extends Error {
  readonly retryable: boolean;
  readonly channel: Channel;

  constructor(message: string, opts: { retryable: boolean; channel: Channel; cause?: unknown }) {
    super(message, opts.cause !== undefined ? { cause: opts.cause } : undefined);
    this.name = "NotificationSendError";
    this.retryable = opts.retryable;
    this.channel = opts.channel;
  }
}

/**
 * Clasificación estándar de códigos HTTP en "vale la pena reintentar":
 * 429 (rate limit) y 5xx (error transitorio del proveedor) sí; cualquier
 * otro 4xx (payload inválido, auth inválida) no. Se exporta para que
 * adapters nuevos (SMS/push) no tengan que reinventar el mismo criterio.
 */
export function isRetryableHttpStatus(status: number): boolean {
  return status === 429 || status >= 500;
}
