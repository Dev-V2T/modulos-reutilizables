import type { WebhookSubscription } from "../types.js";

/** Costura de persistencia para suscripciones salientes (tabla `webhook_endpoints`, ver sql/schema.sql). */
export interface WebhookSubscriptionStore {
  findActiveByEventType(tenantId: string, eventType: string): Promise<readonly WebhookSubscription[]>;
  insert(subscription: WebhookSubscription): Promise<void>;
  pause(id: string): Promise<void>;
  revoke(id: string): Promise<void>;
  rotateSecret(id: string, newSecret: string): Promise<void>;
}
