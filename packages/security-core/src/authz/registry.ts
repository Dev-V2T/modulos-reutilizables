import type { ActionRef, PolicyFn } from "./types.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const registry = new Map<ActionRef, PolicyFn<any>>();

/** Normaliza el ActionRef usado como clave del registry. Hoy es identidad;
 * existe como punto único de cambio si en el futuro se decide namespacing. */
export function permKey(action: ActionRef): string {
  return action;
}

/**
 * Registra la PolicyFn de una acción. Falla fuerte ante doble-registro: un
 * registro accidental duplicado (ej. por un import repetido en el orden
 * incorrecto) es un bug de configuración de autorización, no algo a tolerar
 * silenciosamente.
 */
export function registerPolicy<R>(action: ActionRef, policy: PolicyFn<R>): void {
  const key = permKey(action);
  if (registry.has(key)) {
    throw new Error(
      `[security-core] Ya existe una policy registrada para la acción "${action}". ` +
        "Si es intencional (ej. en tests), llamá primero a __clearPolicyRegistryForTests()."
    );
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  registry.set(key, policy as PolicyFn<any>);
}

export function getPolicy<R>(action: ActionRef): PolicyFn<R> | undefined {
  return registry.get(permKey(action)) as PolicyFn<R> | undefined;
}

export function hasPolicy(action: ActionRef): boolean {
  return registry.has(permKey(action));
}

/** Solo para tests: limpia el registry global entre casos. No usar en runtime de app. */
export function __clearPolicyRegistryForTests(): void {
  registry.clear();
}
