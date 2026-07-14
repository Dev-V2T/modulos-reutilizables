/**
 * Costura de persistencia del rate limiter. `increment` debe ser atómico
 * (equivalente a `INCR` de Redis o un `UPDATE ... RETURNING` en Postgres) —
 * una implementación que hace read-then-write no atómico introduce una
 * carrera bajo concurrencia real y sub-cuenta requests simultáneos.
 */
export interface RateLimiterStore {
  /** Incrementa el contador del bucket `key` y devuelve el nuevo valor. */
  increment(key: string): Promise<number>;
  /** Lee el valor actual del bucket `key` sin incrementarlo (0 si no existe). */
  get(key: string): Promise<number>;
}
