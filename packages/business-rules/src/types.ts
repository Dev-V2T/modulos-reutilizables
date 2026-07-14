import type { ActionRef, Subject } from "@modulos/security-core";

/**
 * Identificador de estado: un string literal de la unión de estados del
 * dominio consumidor (ej. `"nuevo" | "contactado" | "ganado" | "perdido"`).
 * El motor no le asigna ningún significado especial a ningún estado en
 * particular — ni siquiera a `initial` más allá de exponerlo como dato de
 * config (`machine.initial`); cuáles son "terminales" o no es 100%
 * decisión del consumidor, nunca del motor.
 */
export type StateId = string;

/**
 * Entrada de una guarda de negocio. Deliberadamente NO incluye `subject`:
 * ver la nota larga en `TransitionGuard` sobre por qué esa es una frontera
 * dura, no un descuido.
 */
export interface TransitionGuardInput<
  TState extends StateId = StateId,
  TResource = unknown,
  TContext = Record<string, unknown>,
> {
  readonly from: TState;
  readonly to: TState;
  readonly resource: TResource;
  readonly context: TContext;
  readonly now: Date;
}

/**
 * Guarda de negocio: condición adicional sobre la FORMA del recurso o del
 * contexto de la transición (ej. "el lead necesita un monto estimado
 * cargado antes de pasar a 'propuesta enviada'"), evaluada DESPUÉS de que
 * `can()` de `@modulos/security-core` ya autorizó al subject para la
 * `action` de la transición.
 *
 * Deliberadamente NO recibe `subject`. Cualquier regla que dependa de QUIÉN
 * es el subject (ownership, rol, relación con el recurso, "el revisor no
 * puede ser el autor") es autorización (ABAC/ReBAC), no una regla de forma
 * del dato — y por lo tanto pertenece a una `PolicyFn` registrada en
 * `security-core` (`registerPolicy`) para el mismo `action` de la
 * transición, NUNCA a un guard de acá. Esta es una restricción de tipos a
 * propósito (no solo una convención documentada): estructuralmente no hay
 * forma de escribir un guard que dependa de `subject`, así que no puede
 * convertirse por accidente en un segundo mecanismo de autorización que
 * compita con `can()`. Ver README §"Decisiones y supuestos".
 *
 * Se recomienda (no se fuerza) que sea pura y rápida — sin I/O, mismo
 * `(from, to, resource, context, now)` siempre da el mismo resultado — en
 * línea con las guías 2025/2026 de máquinas de estado en TypeScript citadas
 * en el README. El tipo permite devolver `Promise<boolean>` para el caso
 * legítimo (aunque no recomendado por defecto) de necesitar una lectura
 * adicional puramente de datos (nunca de autorización).
 */
export type TransitionGuard<
  TState extends StateId = StateId,
  TResource = unknown,
  TContext = Record<string, unknown>,
> = (input: TransitionGuardInput<TState, TResource, TContext>) => boolean | Promise<boolean>;

export interface TransitionDefinition<
  TState extends StateId = StateId,
  TResource = unknown,
  TContext = Record<string, unknown>,
> {
  /** Identificador de la transición, único por cada estado de origen que la alcanza (ver validación de `defineStateMachine`). */
  readonly name: string;
  /**
   * Estado(s) de origen desde los que esta transición está definida.
   * `"*"` = disponible desde cualquier estado de la máquina (ej.
   * "archivar"). Dos transiciones no pueden compartir `name` si sus `from`
   * se superponen (incluyendo el comodín) — se rechaza en construcción,
   * nunca en runtime: ver `defineStateMachine`.
   */
  readonly from: TState | readonly TState[] | "*";
  readonly to: TState;
  /**
   * `ActionRef` de `@modulos/security-core`: el permiso que `can()` exige
   * para disparar esta transición. Es el ÚNICO mecanismo de autorización
   * que este paquete conoce — no existe un segundo campo paralelo tipo
   * `requiredRole(s)`. Si la regla real es "solo el rol gerente puede
   * aprobar", se resuelve registrando una `PolicyFn` (RBAC/ABAC/ReBAC) para
   * este mismo `action` en `security-core`, exactamente como ya hace
   * `crud-kit` con sus acciones `"<resource>:<verbo>"`.
   */
  readonly action: ActionRef;
  readonly guard?: TransitionGuard<TState, TResource, TContext>;
  /** Documentación humana opcional (ej. para generar diagramas/UI); no afecta la evaluación. */
  readonly description?: string;
}

export interface StateMachineDefinition<
  TState extends StateId = StateId,
  TResource = unknown,
  TContext = Record<string, unknown>,
> {
  /** Identificador de la máquina; solo se usa en mensajes de error/diagnóstico. */
  readonly id: string;
  readonly states: readonly TState[];
  readonly initial: TState;
  readonly transitions: readonly TransitionDefinition<TState, TResource, TContext>[];
}

/** Motivo de rechazo de una transición cuando SÍ se evaluó autorización (`canFire`). */
export type TransitionDenialReason = "UNKNOWN_TRANSITION" | "FORBIDDEN" | "GUARD_REJECTED";

export type TransitionCheckResult<TState extends StateId = StateId> =
  | { readonly allowed: true; readonly to: TState }
  | { readonly allowed: false; readonly reason: TransitionDenialReason; readonly message: string };

/** Resultado de resolver una transición SIN evaluar autorización (`resolveTransition`) — ver README. */
export type TransitionResolution<TState extends StateId = StateId> =
  | { readonly ok: true; readonly to: TState }
  | {
      readonly ok: false;
      readonly reason: "UNKNOWN_TRANSITION" | "GUARD_REJECTED";
      readonly message: string;
    };

/**
 * API pública de una máquina de estados ya construida y validada por
 * `defineStateMachine()`.
 */
export interface StateMachine<
  TState extends StateId = StateId,
  TResource = unknown,
  TContext = Record<string, unknown>,
> {
  readonly id: string;
  readonly states: readonly TState[];
  readonly initial: TState;

  /** Búsqueda estructural pura: no evalúa autorización ni guard. */
  getTransition(from: TState, name: string): TransitionDefinition<TState, TResource, TContext> | undefined;

  /** Todas las transiciones definidas desde `from`, sin filtrar por autorización ni guard — útil para documentación/diagramas. */
  listTransitionsFrom(from: TState): readonly TransitionDefinition<TState, TResource, TContext>[];

  /**
   * Resuelve una transición evaluando SOLO estructura + guard — nunca
   * `can()`. Pensado para usarse dentro de un handler que YA corrió
   * autorización por otra vía (ej. `createTransitionAction()`, que ya
   * ejecutó `can()` como parte de `authedAction()`), para no re-evaluar una
   * `PolicyFn` (potencialmente con I/O) una segunda vez en el mismo
   * request.
   */
  resolveTransition(input: {
    from: TState;
    name: string;
    resource: TResource;
    context?: TContext;
    now?: Date;
  }): Promise<TransitionResolution<TState>>;

  /**
   * Evaluación completa y standalone: estructura + `can()` de
   * `security-core` + guard, en ese orden. Pensada para usarse FUERA de un
   * `authedAction()` (ej. para decidir en un Server Component si mostrar un
   * botón), nunca duplica lo que ya hizo `createTransitionAction()`.
   */
  canFire(input: {
    subject: Subject;
    from: TState;
    name: string;
    resource: TResource;
    context?: TContext;
    now?: Date;
  }): Promise<TransitionCheckResult<TState>>;

  /**
   * Filtra `listTransitionsFrom(from)` a las transiciones que el subject
   * puede disparar AHORA MISMO (permiso + guard). Pensado para UI: "qué
   * botones de acción mostrar" sin listar acciones que fallarían al
   * primer click.
   */
  listAllowedTransitions(input: {
    subject: Subject;
    from: TState;
    resource: TResource;
    context?: TContext;
    now?: Date;
  }): Promise<readonly TransitionDefinition<TState, TResource, TContext>[]>;
}
