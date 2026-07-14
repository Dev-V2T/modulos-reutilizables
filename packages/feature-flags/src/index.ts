/**
 * Barrel público del núcleo — deliberadamente agnóstico de Next.js (mismo
 * criterio que `@modulos/scheduling`, ver su README): no importa `next` en
 * ningún punto del grafo, corre igual en una Server Action, un worker de
 * cola, un cron externo o un script. No reexporta nada de `./security` (ese
 * subpath sí requiere Next, se importa aparte vía `@modulos/feature-flags/
 * security`) ni de `./testing` (subpath propio, para que un fake nunca
 * termine arrastrado por accidente a código de producción).
 */

export * from "./types.js";
export * from "./result.js";
export { resolveFlagValue, resolveMissingFlag } from "./evaluator.js";
export { createInMemoryFlagCache } from "./cache.js";
export type { FlagCache, FlagCacheKey } from "./cache.js";
export { createFeatureFlagService } from "./service.js";
export type {
  EvaluateOptions,
  FeatureFlagService,
  FeatureFlagServiceConfig,
  FlagStore,
} from "./service.js";
