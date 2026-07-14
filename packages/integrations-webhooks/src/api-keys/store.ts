import type { ApiKeyRecord } from "../types.js";
import { verifyApiKeySecret, visiblePrefix } from "./hashing.js";

/**
 * Costura de persistencia para API keys. La app consumidora provee una
 * implementación real (tabla `api_keys` en Postgres/Supabase — ver
 * `sql/schema.sql`); `testing/fakes.ts` provee una versión en memoria para
 * tests. Este paquete no asume Supabase directamente en esta interfaz para
 * poder testear la lógica de resolución sin red.
 */
export interface ApiKeyStore {
  findByPrefix(keyPrefix: string): Promise<ApiKeyRecord | undefined>;
  insert(record: ApiKeyRecord): Promise<void>;
  revoke(id: string): Promise<void>;
  touchLastUsed(id: string, at: string): Promise<void>;
}

export type ResolveApiKeyResult =
  | { ok: true; record: ApiKeyRecord }
  | { ok: false; reason: "NOT_FOUND" | "REVOKED" | "EXPIRED" | "SECRET_MISMATCH" };

/**
 * Resuelve una key completa (recibida ej. en `Authorization: Bearer <key>`)
 * a su `ApiKeyRecord`, verificando estado y secreto. Deny-by-default: toda
 * rama de ambigüedad (no encontrada, revocada, expirada, hash no coincide)
 * devuelve `ok:false` con una razón — nunca lanza para el caso "credencial
 * inválida" (ver security-core, mismo criterio en `can()`).
 *
 * NO actualiza `lastUsedAt` — eso es responsabilidad del llamador
 * (`security/api-key-auth.ts`), después de que también pase el rate limit y
 * `can()`, para no tocar la tabla en el camino "va a ser rechazado igual".
 */
export async function resolveApiKey(
  fullKey: string,
  store: ApiKeyStore,
  now: Date = new Date()
): Promise<ResolveApiKeyResult> {
  const record = await store.findByPrefix(visiblePrefix(fullKey));
  if (!record) {
    return { ok: false, reason: "NOT_FOUND" };
  }
  if (record.status === "revoked") {
    return { ok: false, reason: "REVOKED" };
  }
  if (record.expiresAt && new Date(record.expiresAt) < now) {
    return { ok: false, reason: "EXPIRED" };
  }
  if (!verifyApiKeySecret(fullKey, record.keyHash)) {
    return { ok: false, reason: "SECRET_MISMATCH" };
  }
  return { ok: true, record };
}
