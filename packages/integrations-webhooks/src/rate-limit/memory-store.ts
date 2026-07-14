import type { RateLimiterStore } from "./store.js";

/**
 * Implementación de referencia en memoria de proceso. Sirve para
 * desarrollo local y para los tests de `sliding-window.ts` (ver
 * `tests/rate-limit/sliding-window.test.ts`).
 *
 * NUNCA usar en producción multi-instancia (mismo caveat que
 * `createInMemoryIdempotencyStore` en `@modulos/notifications`): cada
 * instancia del proceso (lambda/pod) tiene su propio `Map`, así que el
 * límite real efectivo es `limit * cantidad_de_instancias`. Para producción,
 * proveer un `RateLimiterStore` respaldado por Redis (`INCR` + `EXPIRE`) o
 * Postgres (ver README, "Limitaciones conocidas").
 */
export function createInMemoryRateLimiterStore(): RateLimiterStore {
  const counts = new Map<string, number>();

  return {
    async increment(key: string): Promise<number> {
      const next = (counts.get(key) ?? 0) + 1;
      counts.set(key, next);
      return next;
    },
    async get(key: string): Promise<number> {
      return counts.get(key) ?? 0;
    },
  };
}
