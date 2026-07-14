import "server-only";
import { z } from "zod";
import { authedAction, type ActionDeps, type ActionRef } from "@modulos/security-core";

import type { FlagCache } from "../cache.js";
import type { FlagStore } from "../service.js";
import type { FlagDefinition, FlagOverride } from "../types.js";

const flagValueSchema = z.union([
  z.boolean(),
  z.string(),
  z.number(),
  z.record(z.string(), z.unknown()),
]);

const setOverrideSchema = z.strictObject({
  flagKey: z.string().min(1).max(200),
  tenantId: z.string().min(1),
  value: flagValueSchema,
  enabled: z.boolean().default(true),
  /** Obligatorio y con longitud mínima a propósito: ver README, "Decisiones
   * y supuestos" §5 — auditabilidad, no solo un campo de texto libre. */
  reason: z.string().min(10, "El motivo del cambio debe tener al menos 10 caracteres."),
});

export interface SetFlagOverrideActionConfig {
  /**
   * `ActionRef` de alto privilegio para overrides POR TENANT, ej.
   * "feature_flags.overrides.manage". Distinto del de kill switch global
   * (ver `createSetGlobalKillSwitchAction`) — ver README, "Decisiones y
   * supuestos" §4.
   */
  action: ActionRef;
  /** Costura de persistencia: en la práctica, el método `upsertOverride` de
   * un `FlagStore` real (ver `service.ts`). Se tipa acá solo con lo que esta
   * acción necesita, para no acoplar la Server Action al resto de
   * `FeatureFlagService`. */
  store: Pick<FlagStore, "upsertOverride">;
  /** Costura de invalidación de cache — opcional, ver README §8 sobre por
   * qué esto es un best-effort local y no la garantía real de propagación. */
  cache?: Pick<FlagCache, "invalidate">;
  deps?: ActionDeps;
  /**
   * Overridea el default (`true`). Ver README, "Decisiones y supuestos" §3:
   * mutar un flag es, por definición del pedido de este paquete, un permiso
   * de alto privilegio — exigir MFA fresco por defecto es la opción más
   * segura, y apagar esto debe ser una decisión explícita y documentada del
   * consumidor, no el comportamiento implícito.
   */
  requireMfa?: boolean;
}

/**
 * STUB de composición — el cableado (Zod `.strictObject()` -> `can()` ->
 * MFA fresco -> handler -> auditoría no bloqueante -> `Result` de
 * `security-core`) sigue el patrón real de `authedAction()` y es correcto en
 * TIPOS y DISEÑO, igual que `createScheduleAppointmentAction()` de
 * `@modulos/scheduling`. Invocar la Server Action resultante hoy propaga el
 * error "no implementado" de `FlagStore.upsertOverride()` real (`service.ts`
 * sigue siendo un stub) hasta que ese store tenga cuerpo.
 */
export function createSetFlagOverrideAction(config: SetFlagOverrideActionConfig) {
  const action = authedAction<z.infer<typeof setOverrideSchema>, undefined, FlagOverride>(
    {
      action: config.action,
      schema: setOverrideSchema,
      requireMfa: config.requireMfa ?? true,
      auditMetadata: (input) => ({
        flagKey: input.flagKey,
        tenantId: input.tenantId,
        enabled: input.enabled,
        reason: input.reason,
        // Deliberadamente NO se audita `value` crudo acá (ver README,
        // "Decisiones y supuestos" §6): podría contener datos de config
        // sensibles. El propio `FlagStore`, si lo necesita, puede versionar
        // el valor completo en su propia tabla (ej. una fila de historial).
      }),
      handler: async (input, _resource, subject) => {
        const now = new Date().toISOString();
        try {
          return await config.store.upsertOverride({
            flagKey: input.flagKey,
            tenantId: input.tenantId,
            value: input.value,
            enabled: input.enabled,
            reason: input.reason,
            createdAt: now,
            updatedAt: now,
            updatedBy: subject.id,
          });
        } finally {
          // Best-effort: invalida ESTA instancia de proceso de inmediato.
          // No sustituye al TTL corto de la cache como mecanismo real de
          // propagación multi-instancia (ver README §8).
          config.cache?.invalidate({ flagKey: input.flagKey, tenantId: input.tenantId });
        }
      },
    },
    config.deps ?? {}
  );

  return (raw: unknown) => action(raw);
}

const setGlobalKillSwitchSchema = z.strictObject({
  flagKey: z.string().min(1).max(200),
  enabled: z.boolean(),
  reason: z.string().min(10, "El motivo del cambio debe tener al menos 10 caracteres."),
});

export interface SetGlobalKillSwitchActionConfig {
  /**
   * `ActionRef` DISTINTO y de privilegio aún MAYOR que el de
   * `SetFlagOverrideActionConfig.action`: togglear esto apaga/prende el
   * flag para TODOS los tenants a la vez. Ej.
   * "feature_flags.global.manage". Ver README, "Decisiones y supuestos" §4.
   */
  action: ActionRef;
  store: Pick<FlagStore, "setDefinitionEnabled">;
  cache?: Pick<FlagCache, "invalidateAll">;
  deps?: ActionDeps;
  /** Ver nota equivalente en `SetFlagOverrideActionConfig.requireMfa`. */
  requireMfa?: boolean;
}

/** Mismo criterio de STUB de composición que `createSetFlagOverrideAction()`. */
export function createSetGlobalKillSwitchAction(config: SetGlobalKillSwitchActionConfig) {
  const action = authedAction<z.infer<typeof setGlobalKillSwitchSchema>, undefined, FlagDefinition>(
    {
      action: config.action,
      schema: setGlobalKillSwitchSchema,
      requireMfa: config.requireMfa ?? true,
      auditMetadata: (input) => ({
        flagKey: input.flagKey,
        enabled: input.enabled,
        reason: input.reason,
      }),
      handler: async (input, _resource, subject) => {
        try {
          return await config.store.setDefinitionEnabled(input.flagKey, input.enabled, subject.id);
        } finally {
          // Un kill switch global invalida TODOS los tenants a la vez, no
          // una sola entrada — por eso `invalidateAll()` y no `invalidate()`
          // puntual (ver `createSetFlagOverrideAction`).
          config.cache?.invalidateAll();
        }
      },
    },
    config.deps ?? {}
  );

  return (raw: unknown) => action(raw);
}
