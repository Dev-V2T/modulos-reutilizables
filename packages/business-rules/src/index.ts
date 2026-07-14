/**
 * Barrel público del entry point raíz: SOLO el motor puro (definición +
 * evaluación de máquina de estados). Deliberadamente NO incluye
 * `createTransitionAction()` — eso vive en el subpath
 * `@modulos/business-rules/transitions`.
 *
 * Nota sobre Next: este entry point importa `can()`/`Subject` de la RAÍZ de
 * `@modulos/security-core` (no de su subpath `/authz`), y esa raíz sí
 * arrastra `next/headers`/`next/navigation` a nivel de módulo (vía
 * `action-wrapper.ts`, aunque `authedAction()` en sí no se llame desde
 * acá). Es una decisión deliberada por correctitud del registry de
 * policies, no un descuido — ver la nota larga en `state-machine.ts` y
 * README §"Decisiones y supuestos". En la práctica, cualquier proyecto que
 * use este paquete ya tiene Next instalado (lo necesita para
 * `security-core` de todos modos), así que el costo real es ~nulo.
 *
 * Tampoco incluye los ejemplos (`@modulos/business-rules/examples`): son
 * demostrativos de un dominio concreto ("lead de venta",
 * "documento de cumplimiento"), no parte del motor agnóstico.
 */
export type {
  StateId,
  StateMachine,
  StateMachineDefinition,
  TransitionCheckResult,
  TransitionDefinition,
  TransitionDenialReason,
  TransitionGuard,
  TransitionGuardInput,
  TransitionResolution,
} from "./types.js";

export { defineStateMachine } from "./state-machine.js";
