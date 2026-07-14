import type { FlagEvaluation, FlagKey, FlagValue, TenantId } from "./types.js";

export interface FlagCacheKey {
  flagKey: FlagKey;
  tenantId: TenantId;
}

export interface FlagCache {
  get<V extends FlagValue>(key: FlagCacheKey): FlagEvaluation<V> | undefined;
  set<V extends FlagValue>(key: FlagCacheKey, evaluation: FlagEvaluation<V>): void;
  /**
   * Invalida una entrada puntual. Pensado para llamarse desde las Server
   * Actions de mutación (`security/actions.ts`) inmediatamente después de
   * escribir, para que ESTA instancia de proceso dispersa de servir el
   * valor viejo sin esperar el TTL. Ver README, "Decisiones y supuestos" §8
   * sobre por qué esto NO es la garantía real de propagación multi-instancia.
   */
  invalidate(key: FlagCacheKey): void;
  /** Invalida todo — usado tras togglear un kill switch GLOBAL, que afecta a
   * todos los tenants a la vez (ver `security/actions.ts`). */
  invalidateAll(): void;
}

function cacheKeyString(key: FlagCacheKey): string {
  return `${key.tenantId}::${key.flagKey}`;
}

/**
 * Cache en memoria de un único proceso, con TTL — implementación REAL (no un
 * stub): es pura estructura de datos + reloj de sistema, sin I/O. Default de
 * `ttlMs = 30_000` (30s): suficientemente corto para que un cambio de flag
 * se propague en un tiempo acotado y predecible AUN si `invalidate()` no
 * llega a esta instancia puntual (ver limitación documentada en README);
 * suficientemente largo para evitar una lectura a `FlagStore` en cada
 * evaluación bajo tráfico normal.
 */
export function createInMemoryFlagCache(ttlMs = 30_000): FlagCache {
  const entries = new Map<string, { evaluation: FlagEvaluation<FlagValue>; expiresAt: number }>();

  return {
    get<V extends FlagValue>(key: FlagCacheKey): FlagEvaluation<V> | undefined {
      const cacheKey = cacheKeyString(key);
      const entry = entries.get(cacheKey);
      if (!entry) return undefined;
      if (Date.now() >= entry.expiresAt) {
        entries.delete(cacheKey);
        return undefined;
      }
      return entry.evaluation as FlagEvaluation<V>;
    },
    set<V extends FlagValue>(key: FlagCacheKey, evaluation: FlagEvaluation<V>): void {
      entries.set(cacheKeyString(key), { evaluation, expiresAt: Date.now() + ttlMs });
    },
    invalidate(key: FlagCacheKey): void {
      entries.delete(cacheKeyString(key));
    },
    invalidateAll(): void {
      entries.clear();
    },
  };
}
