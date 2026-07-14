/**
 * `Result<T>` propio del paquete — mismo criterio que `@modulos/scheduling`
 * (ver su README, decisión 7) y `@modulos/notifications`, y NO el `Result`
 * real de `@modulos/security-core`: importar ese último obliga a resolver
 * `@modulos/security-core/actions`, que arrastra `next/headers`/
 * `next/navigation` a nivel de módulo incluso para quien solo quiere el
 * tipo. Rompería el objetivo de que el núcleo (normalización, similitud,
 * blocking, matching, merge planning) corra también fuera de una app
 * Next.js (worker, cron, job batch nocturno). Forma idéntica a la de
 * `security-core`/`scheduling` a propósito, para reconocer el patrón de
 * inmediato.
 */

export type DeduplicationErrorCode =
  | "VALIDATION_ERROR"
  | "NOT_FOUND"
  | "TENANT_MISMATCH"
  | "CONFLICT"
  | "FORBIDDEN"
  | "INTERNAL_ERROR";

export interface DeduplicationErrorShape {
  code: DeduplicationErrorCode;
  message: string;
  fieldErrors?: Record<string, string[]>;
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: DeduplicationErrorShape };

export function ok<T>(data: T): Result<T> {
  return { ok: true, data };
}

export function err(
  code: DeduplicationErrorCode,
  message: string,
  fieldErrors?: Record<string, string[]>
): Result<never> {
  return { ok: false, error: { code, message, fieldErrors } };
}
