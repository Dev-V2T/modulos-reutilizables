import { createHash } from "node:crypto";
import type { Destinatario } from "../types.js";

export interface IdempotencyRecord {
  estado: "enviado" | "en_cola";
  proveedorId?: string;
  ocurridoEn: string; // ISO 8601
}

/**
 * Costura de idempotencia. La implementación por defecto
 * (`createInMemoryIdempotencyStore`) es un `Map` de proceso — ver README
 * §"Limitaciones conocidas": en un deploy multi-instancia (ej. varias
 * lambdas/pods), dos instancias distintas NO comparten ese `Map`, así que la
 * deduplicación solo es confiable dentro de un mismo proceso. Para
 * multi-instancia real, proveer un `IdempotencyStore` respaldado por
 * Postgres/Redis que implemente esta misma interfaz (2 métodos).
 */
export interface IdempotencyStore {
  get(key: string): Promise<IdempotencyRecord | undefined>;
  put(key: string, record: IdempotencyRecord, ttlMs: number): Promise<void>;
}

interface StoredEntry {
  record: IdempotencyRecord;
  expiresAt: number;
}

export function createInMemoryIdempotencyStore(now: () => Date = () => new Date()): IdempotencyStore {
  const store = new Map<string, StoredEntry>();

  return {
    async get(key: string) {
      const entry = store.get(key);
      if (!entry) return undefined;
      if (entry.expiresAt <= now().getTime()) {
        store.delete(key);
        return undefined;
      }
      return entry.record;
    },
    async put(key: string, record: IdempotencyRecord, ttlMs: number) {
      store.set(key, { record, expiresAt: now().getTime() + ttlMs });
    },
  };
}

/**
 * `JSON.stringify` no garantiza orden de claves estable entre objetos
 * construidos de forma distinta pero equivalentes en contenido; este helper
 * sí lo garantiza (orden alfabético de claves, recursivo), para que la key de
 * idempotencia derivada de `datos` sea determinística sin importar en qué
 * orden el módulo consumidor construyó el objeto.
 */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(",")}}`;
}

/**
 * Deriva una idempotency key determinística de `plantillaId + identidad del
 * destinatario + datos`. La "identidad" del destinatario usa, en orden de
 * preferencia, `userId` > `email` > `telefono` > `pushToken` — el primer
 * campo disponible que identifique de forma estable a la misma persona
 * físi­ca entre reintentos (ver README §"Decisiones y supuestos").
 */
export function buildDefaultIdempotencyKey(input: {
  plantillaId: string;
  destinatario: Destinatario;
  datos: unknown;
}): string {
  const identidad =
    input.destinatario.userId ??
    input.destinatario.email ??
    input.destinatario.telefono ??
    input.destinatario.pushToken ??
    "";
  const payload = `${input.plantillaId}:${identidad}:${stableStringify(input.datos)}`;
  return createHash("sha256").update(payload).digest("hex");
}
