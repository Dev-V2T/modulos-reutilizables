import type { IncomingWebhookSource } from "../types.js";

/**
 * Costura de persistencia para fuentes de webhooks entrantes. Análoga a
 * `ApiKeyStore` — la app consumidora provee la implementación real (tabla
 * `webhook_sources`, ver `sql/schema.sql`).
 */
export interface IncomingWebhookSourceStore {
  findById(id: string): Promise<IncomingWebhookSource | undefined>;
  findByTenant(tenantId: string): Promise<readonly IncomingWebhookSource[]>;
  insert(source: IncomingWebhookSource): Promise<void>;
  rotateSecret(id: string, newSecret: string): Promise<void>;
}
