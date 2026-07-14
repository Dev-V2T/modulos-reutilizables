export interface BackoffOptions {
  baseMs: number;
  maxMs: number;
}

export const DEFAULT_BACKOFF: BackoffOptions = { baseMs: 1_000, maxMs: 5 * 60_000 };

/**
 * Backoff exponencial con "full jitter" (mismo criterio que
 * `@modulos/notifications/core/retry.ts`): `random(0, min(maxMs, baseMs *
 * 2^attempt))`. El jitter completo (no solo +/- un porcentaje) es la
 * recomendación estándar para evitar que reintentos de múltiples entregas
 * fallidas simultáneamente converjan en el mismo instante ("thundering
 * herd") contra el endpoint del cliente.
 */
export function computeBackoffMs(attempt: number, opts: BackoffOptions = DEFAULT_BACKOFF): number {
  const cap = Math.min(opts.maxMs, opts.baseMs * 2 ** attempt);
  return Math.floor(Math.random() * cap);
}

/**
 * Clasifica un status HTTP de respuesta del endpoint del cliente como
 * reintentable o no. Mismo criterio que `isRetryableHttpStatus()` en
 * `@modulos/notifications`: 429/5xx son transitorios (reintentar), 4xx
 * distintos de 429 indican un problema de configuración del endpoint del
 * cliente (URL/payload rechazado) que un reintento no arregla.
 */
export function isRetryableHttpStatus(status: number): boolean {
  return status === 429 || status >= 500;
}
