/**
 * `Result<T>` propio del paquete — mismo criterio documentado en
 * `@modulos/scheduling/src/result.ts` y `@modulos/notifications`: importar
 * el `Result` real de `@modulos/security-core` obligaría a resolver
 * `@modulos/security-core/actions`, que arrastra `next/headers`/
 * `next/navigation` a nivel de módulo incluso para quien solo quiere el
 * tipo. Rompería el objetivo de que el núcleo (versionado, cálculo de
 * vencimiento, cálculo de alertas vencidas) corra también fuera de una app
 * Next.js (worker, cron, script). Forma idéntica a la de `security-core` a
 * propósito, para reconocer el patrón de inmediato. Solo el subpath
 * `./security` (que sí cruza a un cliente vía `authedAction()`) traduce
 * este vocabulario al `ErrorCode` cerrado de `security-core`.
 */

export type DocumentManagementErrorCode =
  | "VALIDATION_ERROR"
  | "NOT_FOUND"
  | "CONFLICT"
  | "FORBIDDEN"
  | "INTERNAL_ERROR";

export interface DocumentManagementErrorShape {
  code: DocumentManagementErrorCode;
  message: string;
  fieldErrors?: Record<string, string[]>;
}

export type Result<T> =
  | { ok: true; data: T }
  | { ok: false; error: DocumentManagementErrorShape };

export function ok<T>(data: T): Result<T> {
  return { ok: true, data };
}

export function err(
  code: DocumentManagementErrorCode,
  message: string,
  fieldErrors?: Record<string, string[]>
): Result<never> {
  return { ok: false, error: { code, message, fieldErrors } };
}

/** Type guard: filtra un array de Result<T> a solo los exitosos, con tipado correcto. */
export function isOk<T>(result: Result<T>): result is { ok: true; data: T } {
  return result.ok;
}
