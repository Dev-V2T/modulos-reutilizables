import type { FlagStore } from "../service.js";
import type { FlagDefinition, FlagKey, FlagOverride } from "../types.js";

/**
 * `FlagStore` en memoria — apto solo para tests unitarios, NUNCA para
 * producción (sin persistencia real, sin RLS, se pierde en cada restart del
 * proceso). Mismo espíritu que `createInMemoryReminderStore()` de
 * `@modulos/scheduling` o `createFakeSubject()` de
 * `@modulos/security-core/testing`.
 */
export function createInMemoryFlagStore(seed?: {
  definitions?: FlagDefinition[];
  overrides?: FlagOverride[];
}): FlagStore {
  const definitions = new Map<FlagKey, FlagDefinition>((seed?.definitions ?? []).map((d) => [d.key, d]));
  const overrides = new Map<string, FlagOverride>(
    (seed?.overrides ?? []).map((o) => [`${o.tenantId}::${o.flagKey}`, o])
  );

  return {
    async getDefinition(key) {
      return definitions.get(key);
    },
    async listDefinitions() {
      return [...definitions.values()];
    },
    async getOverride(key, tenantId) {
      return overrides.get(`${tenantId}::${key}`);
    },
    async listOverridesForTenant(tenantId) {
      return [...overrides.values()].filter((o) => o.tenantId === tenantId);
    },
    async upsertOverride(override) {
      overrides.set(`${override.tenantId}::${override.flagKey}`, override);
      return override;
    },
    async setDefinitionEnabled(key, enabled, updatedBy) {
      const existing = definitions.get(key);
      if (!existing) {
        throw new Error(`createInMemoryFlagStore: no existe la definición "${key}".`);
      }
      const updated: FlagDefinition = {
        ...existing,
        enabled,
        updatedBy,
        updatedAt: new Date().toISOString(),
      };
      definitions.set(key, updated);
      return updated;
    },
  };
}
