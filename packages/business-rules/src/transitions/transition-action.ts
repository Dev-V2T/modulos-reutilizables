import type { ZodType } from "zod";
import { AppError, authedAction, type ActionDeps, type Subject } from "@modulos/security-core";

import type { StateId, StateMachine, TransitionDefinition } from "../types.js";

export interface TransitionActionConfig<
  TState extends StateId,
  TInput,
  TResource,
  TOutput,
  TContext = Record<string, unknown>,
> {
  /** Máquina ya construida vía `defineStateMachine()` (del entry point raíz del paquete). */
  machine: StateMachine<TState, TResource, TContext>;
  /**
   * Nombre de la transición que ESTA Server Action dispara — fijo en
   * config, nunca viaja en el input del cliente. El estado destino (`to`)
   * tampoco lo elige el cliente: lo resuelve `machine` a partir de este
   * nombre y del estado ACTUAL del recurso (`getState(resource)`).
   */
  transitionName: string;
  /**
   * Schema del input del cliente. Por diseño, nunca debería incluir un
   * campo de estado ni de transición — si tu schema tiene un campo
   * `estado`/`to`, estás dejando que el cliente elija el destino, que es
   * exactamente lo que este wrapper existe para impedir.
   */
  schema: ZodType<TInput>;
  /** Extrae el estado ACTUAL del recurso cargado por `loadResource`. */
  getState: (resource: TResource) => TState;
  /** Carga el recurso — misma firma que `loadResource` de `authedAction()`; `undefined` = NOT_FOUND. */
  loadResource: (input: TInput, subject: Subject) => Promise<TResource | undefined>;
  /** Contexto extra para el guard de negocio (además del propio `resource`) — ej. un motivo que viene del input. */
  guardContext?: (input: TInput, resource: TResource, subject: Subject) => TContext;
  /**
   * Persiste el nuevo estado. Recibe `to` YA resuelto por el motor — nunca
   * decide el estado destino por su cuenta. Debe verificar que la mutación
   * afectó una fila real (mismo patrón que `crud-kit`): si la concurrencia
   * cambió el estado entre `loadResource` y acá (ej. UPDATE condicionado a
   * `estado = <from>` que afectó 0 filas), lanzar `new AppError("CONFLICT")`
   * en vez de asumir éxito.
   */
  persist: (input: TInput, resource: TResource, to: TState, subject: Subject) => Promise<TOutput>;
  requireMfa?: boolean;
  mfaFreshnessMs?: number;
  /**
   * Enriquece la metadata de auditoría (que YA incluye `{ transition:
   * transitionName }` por defecto — ver README sobre por qué `from`/`to`
   * NO se agregan automáticamente acá).
   */
  auditMetadata?: (input: TInput, output: TOutput, subject: Subject) => Record<string, unknown>;
}

function collectTransitionsByName<TState extends StateId, TResource, TContext>(
  machine: StateMachine<TState, TResource, TContext>,
  name: string
): TransitionDefinition<TState, TResource, TContext>[] {
  const seen = new Set<TransitionDefinition<TState, TResource, TContext>>();
  for (const state of machine.states) {
    const transition = machine.getTransition(state, name);
    if (transition) {
      seen.add(transition);
    }
  }
  return [...seen];
}

/**
 * Server Action de una única transición, construida SOBRE `authedAction()`
 * de `security-core` — misma filosofía que `createCrudResource()` de
 * `crud-kit`: no reimplementa origin-check, sesión, Zod, `can()` ni
 * auditoría. Los 9 pasos siguen siendo 100% los de `authedAction()`; el
 * trabajo propio de acá es:
 *
 *  1. En CONSTRUCCIÓN (una sola vez, no por request): resolver el `action`
 *     de `authedAction()` a partir de TODAS las `TransitionDefinition` de
 *     `machine` que se llaman `transitionName` (sin importar desde qué
 *     estado). Si `transitionName` no existe en ningún estado, o si existe
 *     con `action` distinto según el estado de origen, falla fuerte en
 *     construcción — ver el porqué en README §"Decisiones y supuestos"
 *     (un único `action` estático no puede variar por request).
 *  2. Dentro de `handler()` (que ya corre DESPUÉS de que `can()` autorizó
 *     el permiso de la transición sobre el recurso cargado): resolver la
 *     transición estructural + guard vía `machine.resolveTransition()` —
 *     sin volver a llamar `can()` (ya se evaluó en el paso 5 de
 *     `authedAction()`; repetirlo sería, en el mejor caso, trabajo
 *     redundante, y en el peor, una segunda llamada a una `PolicyFn` que
 *     puede implicar I/O).
 *  3. Mapear un rechazo estructural/de guard a `AppError("CONFLICT")` (no
 *     `VALIDATION_ERROR` ni `FORBIDDEN`: esos ya se resolvieron en pasos
 *     anteriores de `authedAction()` antes de llegar acá).
 *  4. Invocar `config.persist(...)` con el `to` ya resuelto.
 */
export function createTransitionAction<
  TState extends StateId,
  TInput,
  TResource,
  TOutput,
  TContext = Record<string, unknown>,
>(config: TransitionActionConfig<TState, TInput, TResource, TOutput, TContext>, deps: ActionDeps = {}) {
  const candidates = collectTransitionsByName(config.machine, config.transitionName);

  if (candidates.length === 0) {
    throw new Error(
      `[business-rules] "${config.machine.id}": la transición "${config.transitionName}" no está definida en ` +
        "ningún estado de la máquina."
    );
  }

  const distinctActions = new Set(candidates.map((t) => t.action));
  if (distinctActions.size > 1) {
    throw new Error(
      `[business-rules] "${config.machine.id}": la transición "${config.transitionName}" tiene más de un ` +
        `\`action\` distinto según el estado de origen (${[...distinctActions].join(", ")}). ` +
        "`createTransitionAction()` fija UN único `action` para `authedAction()` en construcción — no puede " +
        "variar por request. Si el permiso realmente depende del estado de origen, modelalo como una PolicyFn " +
        "registrada para un `action` compartido que internamente branchee sobre el estado del recurso " +
        "(`getState(resource)`), o como transiciones con nombres distintos (una `createTransitionAction()` por cada una)."
    );
  }

  const firstCandidate = candidates[0];
  if (!firstCandidate) {
    throw new Error(`[business-rules] "${config.machine.id}": estado interno inesperado resolviendo "${config.transitionName}".`);
  }
  const action = firstCandidate.action;

  return authedAction<TInput, TResource, TOutput>(
    {
      action,
      schema: config.schema,
      loadResource: config.loadResource,
      requireMfa: config.requireMfa,
      mfaFreshnessMs: config.mfaFreshnessMs,
      handler: async (input, resource, subject) => {
        const from = config.getState(resource);
        const context = config.guardContext
          ? config.guardContext(input, resource, subject)
          : ({} as TContext);

        const resolution = await config.machine.resolveTransition({
          from,
          name: config.transitionName,
          resource,
          context,
        });

        if (!resolution.ok) {
          // UNKNOWN_TRANSITION (ej. el estado cambió entre que el cliente
          // vio el botón y este request) o GUARD_REJECTED: ambos son un
          // conflicto de estado del recurso frente a la petición, no un
          // error de validación de input ni de autorización — esos ya se
          // resolvieron en pasos anteriores de `authedAction()`. Se
          // mapean a CONFLICT, con el motivo puntual en `fieldErrors`.
          throw new AppError("CONFLICT", resolution.message, {
            transition: [resolution.reason],
          });
        }

        return config.persist(input, resource, resolution.to, subject);
      },
      auditMetadata: (input, output, subject) => ({
        transition: config.transitionName,
        ...(config.auditMetadata ? config.auditMetadata(input, output, subject) : {}),
      }),
    },
    deps
  );
}
