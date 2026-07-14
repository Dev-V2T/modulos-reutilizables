import type { FlagCache } from "./cache.js";
import type { Result } from "./result.js";
import type { FlagDefinition, FlagEvaluation, FlagKey, FlagOverride, FlagValue, TenantId } from "./types.js";

/**
 * Puerto de persistencia inyectable — mismo patrón que `AppointmentStore` de
 * `@modulos/scheduling` o `IdempotencyStore` de `@modulos/notifications`:
 * este paquete NUNCA crea un cliente Supabase por su cuenta ni sabe nada de
 * `next/headers`/cookies en el núcleo. El módulo consumidor implementa esta
 * interfaz contra sus propias tablas (ver `sql/schema.sql` para el esquema
 * de referencia).
 */
export interface FlagStore {
  getDefinition(key: FlagKey): Promise<FlagDefinition | undefined>;
  listDefinitions(): Promise<FlagDefinition[]>;
  getOverride(key: FlagKey, tenantId: TenantId): Promise<FlagOverride | undefined>;
  listOverridesForTenant(tenantId: TenantId): Promise<FlagOverride[]>;
  /**
   * Crea o reemplaza el override completo (upsert) — nunca un PATCH parcial:
   * ver README, decisión sobre por qué `reason` es obligatorio en TODA
   * escritura, incluida una que solo cambia `enabled`.
   */
  upsertOverride(override: FlagOverride): Promise<FlagOverride>;
  /**
   * Alterna el kill switch GLOBAL de una definición. Separado de
   * `upsertOverride()` a propósito: son dos privilegios distintos con dos
   * `ActionRef` distintos en `security/actions.ts` (ver README, "Decisiones
   * y supuestos" §4) — un admin de un tenant puntual nunca debería, por
   * transitividad de un único permiso, poder apagar el flag para TODOS.
   */
  setDefinitionEnabled(key: FlagKey, enabled: boolean, updatedBy: string): Promise<FlagDefinition>;
}

export interface FeatureFlagServiceConfig {
  store: FlagStore;
  /** Opcional: sin cache, cada `evaluate()` golpea el store directamente
   * (correcto pero más lento) — ver `createInMemoryFlagCache()`. */
  cache?: FlagCache;
}

export interface EvaluateOptions {
  tenantId: TenantId;
  /**
   * Valor devuelto si no existe ninguna `FlagDefinition` para la key (ver
   * `resolveMissingFlag()` en `evaluator.ts`). Obligatorio a propósito: fuerza
   * al caller a decidir explícitamente "¿qué pasa si este flag todavía no
   * existe?" en vez de heredar un default implícito potencialmente
   * peligroso.
   */
  fallback: FlagValue;
}

export interface FeatureFlagService {
  /**
   * Debe: (1) intentar `cache.get()` si hay cache configurada y devolverlo
   * envuelto en `ok()` sin tocar el store en ese caso; (2) si no hay hit,
   * pedir `store.getDefinition(key)` y `store.getOverride(key, tenantId)` en
   * paralelo (`Promise.all`, nunca secuencial); (3) si no hay definición,
   * devolver `ok(resolveMissingFlag(key, opts.fallback))` SIN cachear ese
   * resultado (cachear un flag inexistente ocultaría un typo/flag borrado
   * detrás de un TTL); (4) si hay definición, `resolveFlagValue()` y
   * cachear el resultado antes de devolverlo; (5) cualquier excepción del
   * store debe capturarse y mapearse a `err("INTERNAL_ERROR", ...)` — NUNCA
   * dejarla propagar cruda ni, sobre todo, devolver silenciosamente el
   * `fallback` como si fuera una respuesta válida: un fallo real de lectura
   * debe ser visible y distinguible de "flag no configurado".
   */
  evaluate<V extends FlagValue>(key: FlagKey, opts: EvaluateOptions): Promise<Result<FlagEvaluation<V>>>;

  /**
   * Debe evaluar un conjunto explícito de flags para un tenant en una sola
   * pasada: `store.listDefinitions()` + `store.listOverridesForTenant()`
   * (una query cada una, nunca N+1 por flag) y luego `resolveFlagValue()`
   * por cada key pedida. Las keys pedidas que no tengan definición resuelven
   * con `resolveMissingFlag(key, fallback)` igual que `evaluate()`.
   *
   * Pensado específicamente para el borde Server Component -> Client
   * Component: el caller SIEMPRE pide un array explícito y acotado de
   * `keys`, nunca "todos los flags" — ver README, decisión sobre por qué
   * este paquete no expone el inventario completo de flags de un tenant de
   * una sola vez (riesgo de filtrar por serialización a un Client Component
   * qué funcionalidades/kill switches internos existen).
   */
  evaluateMany(
    keys: FlagKey[],
    opts: { tenantId: TenantId; fallback: FlagValue }
  ): Promise<Result<Record<FlagKey, FlagEvaluation>>>;
}

/**
 * STUB — diseño fijado (contrato de `FeatureFlagService` arriba),
 * implementación pendiente. Ver el comentario de cada método para el
 * algoritmo previsto; la pieza pura ya resuelta (`resolveFlagValue()` /
 * `resolveMissingFlag()` en `evaluator.ts`) es exactamente lo que esta
 * implementación debe invocar una vez que tenga definición + override en
 * mano desde `config.store`.
 */
export function createFeatureFlagService(_config: FeatureFlagServiceConfig): FeatureFlagService {
  throw new Error(
    "createFeatureFlagService() no implementado — ver comentarios de diseño en FeatureFlagService (src/service.ts)."
  );
}
