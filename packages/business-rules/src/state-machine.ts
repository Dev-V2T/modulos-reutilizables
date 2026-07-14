import { can } from "@modulos/security-core";
import type { Subject } from "@modulos/security-core";
import type {
  StateId,
  StateMachine,
  StateMachineDefinition,
  TransitionCheckResult,
  TransitionDefinition,
  TransitionResolution,
} from "./types.js";

function normalizeFrom<TState extends StateId>(from: TState | readonly TState[] | "*"): "*" | TState[] {
  if (from === "*") return "*";
  // `typeof from === "string"` (en vez de `Array.isArray`) narrowea de forma
  // inequívoca un genérico `TState extends string` sin depender de cómo TS
  // resuelva la variance de `readonly TState[]` frente a `any[]` en el
  // guard de `Array.isArray` — evita un posible error de tipos frágil ante
  // cambios de versión de TypeScript.
  if (typeof from === "string") return [from];
  return [...from];
}

function overlaps<TState extends StateId>(a: "*" | TState[], b: "*" | TState[]): boolean {
  if (a === "*" || b === "*") return true;
  const setB = new Set(b);
  return a.some((s) => setB.has(s));
}

/**
 * Valida la config en construcción — nunca en runtime. Falla fuerte y con
 * mensajes específicos: un error de config de máquina de estados es un bug
 * del módulo consumidor, no algo a descubrir en el primer request real (ver
 * README, principio "hacer imposibles las transiciones inválidas").
 */
function validateDefinition<TState extends StateId, TResource, TContext>(
  definition: StateMachineDefinition<TState, TResource, TContext>
): void {
  if (!definition.id || definition.id.trim() === "") {
    throw new Error("[business-rules] `id` de la máquina no puede estar vacío.");
  }
  const prefix = `[business-rules] "${definition.id}":`;

  if (!definition.states || definition.states.length === 0) {
    throw new Error(`${prefix} \`states\` no puede estar vacío.`);
  }
  const stateSet = new Set<TState>(definition.states);
  if (stateSet.size !== definition.states.length) {
    throw new Error(`${prefix} \`states\` tiene estados duplicados.`);
  }
  if (!stateSet.has(definition.initial)) {
    throw new Error(`${prefix} \`initial\` ("${definition.initial}") no está en \`states\`.`);
  }
  if (!definition.transitions || definition.transitions.length === 0) {
    throw new Error(
      `${prefix} \`transitions\` no puede estar vacío. Una máquina sin transiciones nunca puede cambiar de ` +
        "estado; si de verdad es lo que necesitás, definí al menos una transición explícita (ej. un self-loop) " +
        "para dejarlo documentado en config, no implícito."
    );
  }

  const byName = new Map<string, Array<{ from: "*" | TState[] }>>();

  for (const transition of definition.transitions) {
    if (!transition.name || transition.name.trim() === "") {
      throw new Error(`${prefix} hay una transición con \`name\` vacío.`);
    }
    if (!transition.action || transition.action.trim() === "") {
      throw new Error(
        `${prefix} la transición "${transition.name}" no tiene \`action\` (ActionRef de security-core que ` +
          "`can()` va a exigir para dispararla)."
      );
    }
    if (!stateSet.has(transition.to)) {
      throw new Error(
        `${prefix} la transición "${transition.name}" apunta a un \`to\` ("${transition.to}") que no está en \`states\`.`
      );
    }

    const from = normalizeFrom(transition.from);
    if (from !== "*") {
      if (from.length === 0) {
        throw new Error(`${prefix} la transición "${transition.name}" tiene \`from\` vacío.`);
      }
      for (const s of from) {
        if (!stateSet.has(s)) {
          throw new Error(
            `${prefix} la transición "${transition.name}" referencia un \`from\` ("${s}") que no está en \`states\`.`
          );
        }
      }
    }

    const existing = byName.get(transition.name) ?? [];
    for (const other of existing) {
      if (overlaps(from, other.from)) {
        throw new Error(
          `${prefix} hay más de una transición llamada "${transition.name}" con estados de origen superpuestos. ` +
            "Cada par (estado, nombre de transición) debe resolver a una única transición activa determinística " +
            "— sin esto, cuál `to`/`action` aplica sería ambiguo. Renombrá una de las dos, o achicá sus `from` " +
            "para que dejen de superponerse."
        );
      }
    }
    existing.push({ from });
    byName.set(transition.name, existing);
  }
}

/**
 * Construye una máquina de estados a partir de una config declarativa.
 * Agnóstica de negocio: no conoce "lead", "documento" ni ninguna entidad
 * concreta — esos son los ejemplos en `src/examples/`, no parte del motor.
 *
 * `can()`/`Subject`/`ActionRef` se importan de la RAÍZ de
 * `@modulos/security-core` (no del subpath `/authz`) a propósito, aunque
 * eso arrastra el requisito transitivo de Next (`action-wrapper.ts` importa
 * `next/headers`/`next/navigation` a nivel de módulo dentro de ese mismo
 * bundle raíz). Se consideró y se descartó importar desde `/authz` para
 * evitar ese requisito y dejar el motor puro 100% libre de Next: con
 * `tsup`/`splitting: false` y un entry point por subpath (la config real de
 * `security-core` en este workspace), cada subpath se bundlea de forma
 * independiente, y el `Map` singleton de `authz/registry.ts` puede terminar
 * inlineado por separado en el chunk de `/authz` y en el de la raíz — el
 * mismo fenómeno que documenta `crud-kit` en su README (hallazgo sobre
 * `security-core` vs. `security-core/testing`). Como la convención de TODO
 * el ecosistema (`crud-kit`, y cualquier `policies.ts` de un módulo) es
 * registrar `PolicyFn` vía `registerPolicy()` importado de la RAÍZ, un
 * `can()` de este motor resuelto contra el chunk de `/authz` correría el
 * riesgo real de no ver esas policies — silenciosamente, sin ningún error.
 * Se prioriza esa correctitud por sobre ahorrarse la dependencia transitiva
 * de Next en el motor puro. Ver README §"Decisiones y supuestos".
 */
export function defineStateMachine<TState extends StateId, TResource = unknown, TContext = Record<string, unknown>>(
  definition: StateMachineDefinition<TState, TResource, TContext>
): StateMachine<TState, TResource, TContext> {
  validateDefinition(definition);

  function matches(transition: TransitionDefinition<TState, TResource, TContext>, from: TState): boolean {
    if (transition.from === "*") return true;
    if (typeof transition.from === "string") return transition.from === from;
    return transition.from.includes(from);
  }

  function getTransition(from: TState, name: string): TransitionDefinition<TState, TResource, TContext> | undefined {
    return definition.transitions.find((t) => t.name === name && matches(t, from));
  }

  function listTransitionsFrom(from: TState): readonly TransitionDefinition<TState, TResource, TContext>[] {
    return definition.transitions.filter((t) => matches(t, from));
  }

  async function evaluateGuard(
    transition: TransitionDefinition<TState, TResource, TContext>,
    from: TState,
    resource: TResource,
    context: TContext,
    now: Date
  ): Promise<TransitionResolution<TState>> {
    if (!transition.guard) {
      return { ok: true, to: transition.to };
    }
    const passed = await transition.guard({ from, to: transition.to, resource, context, now });
    if (!passed) {
      return {
        ok: false,
        reason: "GUARD_REJECTED",
        message:
          `[business-rules] "${definition.id}": la transición "${transition.name}" no cumple la condición de ` +
          "negocio requerida (guard).",
      };
    }
    return { ok: true, to: transition.to };
  }

  async function resolveTransition(input: {
    from: TState;
    name: string;
    resource: TResource;
    context?: TContext;
    now?: Date;
  }): Promise<TransitionResolution<TState>> {
    const transition = getTransition(input.from, input.name);
    if (!transition) {
      return {
        ok: false,
        reason: "UNKNOWN_TRANSITION",
        message:
          `[business-rules] "${definition.id}": la transición "${input.name}" no está definida desde el estado ` +
          `"${input.from}".`,
      };
    }
    return evaluateGuard(transition, input.from, input.resource, (input.context ?? {}) as TContext, input.now ?? new Date());
  }

  async function canFire(input: {
    subject: Subject;
    from: TState;
    name: string;
    resource: TResource;
    context?: TContext;
    now?: Date;
  }): Promise<TransitionCheckResult<TState>> {
    const now = input.now ?? new Date();
    const transition = getTransition(input.from, input.name);
    if (!transition) {
      return {
        allowed: false,
        reason: "UNKNOWN_TRANSITION",
        message:
          `[business-rules] "${definition.id}": la transición "${input.name}" no está definida desde el estado ` +
          `"${input.from}".`,
      };
    }

    const authorized = await can(input.subject, transition.action, input.resource, { now });
    if (!authorized) {
      return {
        allowed: false,
        reason: "FORBIDDEN",
        message:
          `[business-rules] "${definition.id}": el subject no está autorizado ("${transition.action}") para ` +
          `disparar "${input.name}".`,
      };
    }

    const resolution = await evaluateGuard(transition, input.from, input.resource, (input.context ?? {}) as TContext, now);
    if (!resolution.ok) {
      return { allowed: false, reason: resolution.reason, message: resolution.message };
    }
    return { allowed: true, to: resolution.to };
  }

  async function listAllowedTransitions(input: {
    subject: Subject;
    from: TState;
    resource: TResource;
    context?: TContext;
    now?: Date;
  }): Promise<readonly TransitionDefinition<TState, TResource, TContext>[]> {
    const now = input.now ?? new Date();
    const candidates = listTransitionsFrom(input.from);

    const checked = await Promise.all(
      candidates.map(async (transition) => {
        const authorized = await can(input.subject, transition.action, input.resource, { now });
        if (!authorized) return null;
        const resolution = await evaluateGuard(
          transition,
          input.from,
          input.resource,
          (input.context ?? {}) as TContext,
          now
        );
        return resolution.ok ? transition : null;
      })
    );

    return checked.filter((t): t is TransitionDefinition<TState, TResource, TContext> => t !== null);
  }

  return {
    id: definition.id,
    states: definition.states,
    initial: definition.initial,
    getTransition,
    listTransitionsFrom,
    resolveTransition,
    canFire,
    listAllowedTransitions,
  };
}
