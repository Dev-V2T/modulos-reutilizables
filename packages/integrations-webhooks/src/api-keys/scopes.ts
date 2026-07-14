import type { Scope } from "../types.js";

/**
 * Helpers de scopes. Deliberadamente triviales (`Array.includes`/`every`):
 * la decisión de diseño importante ya está tomada en `security/api-key-auth.ts`
 * (mapear `scopes` 1:1 a `Subject.permissions` y reusar `can()` de
 * security-core), no acá. Existen como punto único para chequeos de scopes
 * fuera del flujo de `can()` (ej. una UI de administración que quiere
 * mostrar/ocultar una acción según los scopes de la key actual).
 */

export function hasScope(granted: readonly Scope[], required: Scope): boolean {
  return granted.includes(required);
}

export function hasAllScopes(granted: readonly Scope[], required: readonly Scope[]): boolean {
  return required.every((scope) => granted.includes(scope));
}
