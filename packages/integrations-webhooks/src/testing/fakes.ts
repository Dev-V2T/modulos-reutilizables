import type { ApiKeyRecord } from "../types.js";
import type { ApiKeyStore } from "../api-keys/store.js";

/**
 * Fakes en memoria para tests de la app consumidora (mismo espíritu que
 * `@modulos/security-core/testing`): permiten testear `withApiKeyAuth`,
 * `resolveApiKey`, etc. sin Postgres/Supabase real.
 */
export function createFakeApiKeyStore(seed: readonly ApiKeyRecord[] = []): ApiKeyStore {
  const byId = new Map(seed.map((r) => [r.id, r]));

  return {
    async findByPrefix(keyPrefix: string): Promise<ApiKeyRecord | undefined> {
      for (const record of byId.values()) {
        if (record.keyPrefix === keyPrefix) return record;
      }
      return undefined;
    },
    async insert(record: ApiKeyRecord): Promise<void> {
      byId.set(record.id, record);
    },
    async revoke(id: string): Promise<void> {
      const record = byId.get(id);
      if (record) byId.set(id, { ...record, status: "revoked" });
    },
    async touchLastUsed(id: string, at: string): Promise<void> {
      const record = byId.get(id);
      if (record) byId.set(id, { ...record, lastUsedAt: at });
    },
  };
}

export { createInMemoryRateLimiterStore } from "../rate-limit/memory-store.js";
export { createInMemoryReplayStore } from "../webhooks-in/replay-store.js";
