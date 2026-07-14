import type { FlagDefinition, FlagEvaluation, FlagOverride, FlagValue } from "./types.js";

/**
 * Resolución PURA de un valor de flag: sin I/O, sin caché, sin `Subject`.
 * Implementación REAL (no un stub) — es la pieza suficientemente chica y
 * central al requisito de negocio ("kill switch siempre gana") como para
 * dejarla resuelta en el esqueleto, mismo criterio que
 * `resolveVisibilityScope()` en `@modulos/scheduling`.
 *
 * Orden de precedencia (de mayor a menor privilegio de override):
 *  1. `definition.enabled === false` -> kill switch GLOBAL: `defaultValue`,
 *     reason "GLOBAL_DISABLED". Gana SIEMPRE, incluso sobre un override de
 *     tenant con `enabled: true` — ver README, "Decisiones y supuestos" §2,
 *     el porqué de que esto sea intencional y no un bug de precedencia.
 *  2. `override` presente y `override.enabled === false` -> kill switch de
 *     ESE tenant: `defaultValue`, reason "TENANT_DISABLED".
 *  3. `override` presente y `override.enabled === true` -> `override.value`,
 *     reason "TENANT_OVERRIDE".
 *  4. Sin override -> `defaultValue`, reason "DEFAULT".
 */
export function resolveFlagValue<V extends FlagValue>(
  definition: FlagDefinition<V>,
  override: FlagOverride<V> | undefined,
  now: Date = new Date()
): FlagEvaluation<V> {
  const evaluatedAt = now.toISOString();

  if (!definition.enabled) {
    return {
      flagKey: definition.key,
      value: definition.defaultValue,
      reason: "GLOBAL_DISABLED",
      evaluatedAt,
    };
  }

  if (override) {
    if (!override.enabled) {
      return {
        flagKey: definition.key,
        value: definition.defaultValue,
        reason: "TENANT_DISABLED",
        evaluatedAt,
      };
    }
    return {
      flagKey: definition.key,
      value: override.value,
      reason: "TENANT_OVERRIDE",
      evaluatedAt,
    };
  }

  return {
    flagKey: definition.key,
    value: definition.defaultValue,
    reason: "DEFAULT",
    evaluatedAt,
  };
}

/**
 * Fallback para cuando NO existe ninguna `FlagDefinition` para la key
 * pedida (ej. typo, flag borrado, flag todavía no seedeado). Nunca lanza:
 * un flag mal tipeado no puede tumbar la request que lo consulta. El
 * `fallback` es SIEMPRE explícito, provisto por el caller (ver
 * `EvaluateOptions` en `service.ts`) — nunca hay un default implícito global
 * (ej. `true`), precisamente porque asumir "prendido" para algo que ni
 * siquiera está configurado sería el peor default posible para un flag que
 * puede exponer datos sensibles. Ver README, "Decisiones y supuestos" §7.
 */
export function resolveMissingFlag<V extends FlagValue>(
  flagKey: string,
  fallback: V,
  now: Date = new Date()
): FlagEvaluation<V> {
  return { flagKey, value: fallback, reason: "STATIC_DEFAULT", evaluatedAt: now.toISOString() };
}
