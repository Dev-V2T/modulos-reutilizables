/**
 * `Result<T>` propio del paquete — mismo criterio que `@modulos/scheduling` y
 * `@modulos/notifications` (ver sus READMEs, "Decisiones y supuestos") y NO
 * el `Result` real de `@modulos/security-core`: importar ese último obliga a
 * resolver `@modulos/security-core/actions`, que arrastra
 * `next/headers`/`next/navigation` a nivel de módulo incluso para quien solo
 * quiere el tipo. Rompería el objetivo de que la evaluación de flags
 * (`evaluator.ts`, `cache.ts`, `service.ts`) corra también fuera de una app
 * Next.js (worker, cron, script, Edge Function). Forma idéntica a la de
 * `security-core` a propósito, para reconocer el patrón de inmediato — solo
 * `security/actions.ts` (que sí requiere Next) usa el `Result` real.
 */

export type FeatureFlagsErrorCode = "VALIDATION_ERROR" | "NOT_FOUND" | "FORBIDDEN" | "INTERNAL_ERROR";

export interface FeatureFlagsErrorShape {
  code: FeatureFlagsErrorCode;
  message: string;
  fieldErrors?: Record<string, string[]>;
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: FeatureFlagsErrorShape };

export function ok<T>(data: T): Result<T> {
  return { ok: true, data };
}

export function err(
  code: FeatureFlagsErrorCode,
  message: string,
  fieldErrors?: Record<string, string[]>
): Result<never> {
  return { ok: false, error: { code, message, fieldErrors } };
}
