/**
 * Barrel del subpath `@modulos/feature-flags/security` — el único punto de
 * este paquete que requiere Next.js (transitivamente, vía `authedAction()`
 * de `@modulos/security-core`). Importalo solo si vas a exponer mutaciones
 * de flags como Server Actions autorizadas.
 */

export {
  createSetFlagOverrideAction,
  createSetGlobalKillSwitchAction,
} from "./actions.js";
export type {
  SetFlagOverrideActionConfig,
  SetGlobalKillSwitchActionConfig,
} from "./actions.js";
