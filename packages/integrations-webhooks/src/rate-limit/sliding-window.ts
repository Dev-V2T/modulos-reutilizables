import type { RateLimitDecision } from "../types.js";
import type { RateLimiterStore } from "./store.js";

/**
 * Algoritmo "sliding window counter" (ver README, "Investigación previa"):
 * aproxima una ventana deslizante con dos contadores de ventana fija
 * (actual + anterior), ponderando la ventana anterior por la fracción de
 * ella que todavía "cae dentro" de la ventana deslizante actual. Es el
 * balance recomendado entre el costo de memoria de un contador simple
 * (ventana fija, permite ráfagas de 2x en el borde) y la precisión de un
 * log completo de timestamps (token bucket con log, costoso a escala).
 *
 * Deliberadamente NO incluye el `RateLimiterStore` de producción (Redis):
 * ver `memory-store.ts` para el default de desarrollo y sus limitaciones.
 */
export function createSlidingWindowRateLimiter(store: RateLimiterStore) {
  return async function check(
    key: string,
    limit: number,
    windowMs: number,
    now: number = Date.now()
  ): Promise<RateLimitDecision> {
    const currentWindowStart = Math.floor(now / windowMs) * windowMs;
    const previousWindowStart = currentWindowStart - windowMs;

    const currentCount = await store.increment(`${key}:${currentWindowStart}`);
    const previousCount = await store.get(`${key}:${previousWindowStart}`);

    const elapsedInCurrentWindow = now - currentWindowStart;
    const weightOfPreviousWindow = 1 - elapsedInCurrentWindow / windowMs;
    const estimated = previousCount * weightOfPreviousWindow + currentCount;

    return {
      allowed: estimated <= limit,
      remaining: Math.max(0, Math.floor(limit - estimated)),
      limit,
      resetAt: new Date(currentWindowStart + windowMs).toISOString(),
    };
  };
}
