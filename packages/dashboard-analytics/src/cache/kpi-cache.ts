import type { KpiScope, KpiValue, ResolvedPeriod } from "../types.js";

/** TTL default para valores cacheados cuando `KpiDefinition.refreshIntervalSeconds`
 * no se especifica. 60s: balancea "en tiempo real" (un vendedor que recarga
 * su dashboard ve datos de como máximo un minuto de anterioridad) contra no
 * pegarle a la fuente de datos en cada render — ver README §"Decisiones y
 * supuestos" sobre por qué no es 0 (sin cache) ni 5 minutos. */
export const DEFAULT_KPI_TTL_SECONDS = 60;

/**
 * Clave de cache determinística: mismo KPI + mismo scope RESUELTO
 * (`scope.key`, no `subjectIds` completo, que puede ser largo) + mismo
 * preset/rango de período. Dos requests del mismo gerente para el mismo
 * equipo y el mismo "mtd" comparten entrada; dos vendedores del mismo equipo
 * pidiendo scope "own" NUNCA comparten entrada (`scope.key` distinto), así
 * que no hay forma de que una respuesta cacheada para un subject se sirva a
 * otro por error de clave.
 */
export function buildKpiCacheKey(kpiId: string, scope: Pick<KpiScope, "type" | "key">, period: ResolvedPeriod): string {
  return [kpiId, scope.type, scope.key, period.preset, period.startIso, period.endIso].join("::");
}

export interface KpiCacheEntry {
  value: KpiValue;
  expiresAtMs: number;
}

/**
 * Costura de cache pluggeable — mismo espíritu que `AuditSink` de
 * `security-core`: una interfaz mínima que `computeKpi()` consume, sin
 * conocer la implementación concreta.
 */
export interface KpiCache {
  get(key: string): Promise<KpiCacheEntry | undefined>;
  set(key: string, entry: KpiCacheEntry): Promise<void>;
}

/**
 * Implementación en memoria del proceso — la única que este paquete
 * provee. Suficiente para un solo servidor/instancia de desarrollo; NO
 * comparte estado entre instancias de un deploy con múltiples réplicas (ver
 * README §"Decisiones y supuestos" y "Limitaciones conocidas": producción
 * con más de una instancia debería inyectar un `KpiCache` respaldado por
 * Redis/Upstash implementando esta misma interfaz de 2 métodos).
 */
export class InMemoryKpiCache implements KpiCache {
  private readonly store = new Map<string, KpiCacheEntry>();

  async get(key: string): Promise<KpiCacheEntry | undefined> {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (entry.expiresAtMs <= Date.now()) {
      // Vencido: se devuelve igual (el caller decide si lo usa como
      // "stale" en un fallback) pero se elimina de la store para no
      // acumular entradas muertas indefinidamente.
      this.store.delete(key);
      return entry;
    }
    return entry;
  }

  async set(key: string, entry: KpiCacheEntry): Promise<void> {
    this.store.set(key, entry);
  }

  /** Solo para tests. */
  clear(): void {
    this.store.clear();
  }

  get size(): number {
    return this.store.size;
  }
}
