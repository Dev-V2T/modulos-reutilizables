/**
 * Segunda capa anti-replay, además de la ventana de tolerancia de timestamp
 * en `verifyIncomingWebhook()`: un atacante que capture una entrega VÁLIDA
 * dentro de la ventana de tolerancia (ej. 5 minutos) todavía podría
 * reenviarla dentro de esa misma ventana. `ReplayStore` guarda los
 * identificadores de evento ya vistos para rechazar duplicados exactos,
 * igual que el patrón de dedupe local documentado en
 * `@modulos/notifications` (`core/idempotency.ts`).
 */
export interface ReplayStore {
  /** true si `eventId` ya fue procesado (para esta fuente) dentro de la ventana vigente. */
  hasSeen(sourceId: string, eventId: string): Promise<boolean>;
  /** Marca `eventId` como procesado. `ttlMs` debe ser >= la ventana de tolerancia de firma. */
  markSeen(sourceId: string, eventId: string, ttlMs: number): Promise<void>;
}

/**
 * Implementación de referencia en memoria. Mismo caveat que
 * `createInMemoryRateLimiterStore`: no apta para múltiples instancias de
 * proceso en producción — usar una tabla Postgres (`replay_nonces`, ver
 * `sql/schema.sql`) o Redis con `SET NX PX` para ese caso.
 */
export function createInMemoryReplayStore(): ReplayStore {
  const seen = new Map<string, number>(); // `${sourceId}:${eventId}` -> expiresAtMs

  function sweep(now: number): void {
    for (const [key, expiresAt] of seen) {
      if (expiresAt <= now) {
        seen.delete(key);
      }
    }
  }

  return {
    async hasSeen(sourceId: string, eventId: string): Promise<boolean> {
      const now = Date.now();
      sweep(now);
      const expiresAt = seen.get(`${sourceId}:${eventId}`);
      return expiresAt !== undefined && expiresAt > now;
    },
    async markSeen(sourceId: string, eventId: string, ttlMs: number): Promise<void> {
      seen.set(`${sourceId}:${eventId}`, Date.now() + ttlMs);
    },
  };
}
