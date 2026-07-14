import type { WebhookDelivery } from "../types.js";

/** Costura de persistencia para el log de entregas (tabla `webhook_deliveries`, ver sql/schema.sql). */
export interface WebhookDeliveryStore {
  insert(delivery: WebhookDelivery): Promise<void>;
  update(id: string, patch: Partial<WebhookDelivery>): Promise<void>;
  /** Entregas con `status: "failed"` y `nextRetryAt` vencido — candidatas al próximo ciclo de reintento. */
  findDueForRetry(now: Date): Promise<readonly WebhookDelivery[]>;
}
