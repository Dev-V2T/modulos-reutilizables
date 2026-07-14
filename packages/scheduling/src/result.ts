/**
 * `Result<T>` propio del paquete — mismo criterio que `@modulos/notifications`
 * (ver su README, "Decisiones y supuestos" punto 1) y NO el `Result` real de
 * `@modulos/security-core`: importar ese último obliga a resolver
 * `@modulos/security-core/actions`, que arrastra `next/headers`/
 * `next/navigation` a nivel de módulo incluso para quien solo quiere el tipo.
 * Rompería el objetivo de que el núcleo (detección de solapamiento,
 * recurrencia, cálculo de recordatorios vencidos) corra también fuera de una
 * app Next.js (worker, cron, script). Forma idéntica a la de `security-core`
 * a propósito, para reconocer el patrón de inmediato.
 */

export type SchedulingErrorCode =
  | "VALIDATION_ERROR"
  | "NOT_FOUND"
  | "CONFLICT"
  | "FORBIDDEN"
  | "INTERNAL_ERROR";

export interface SchedulingErrorShape {
  code: SchedulingErrorCode;
  message: string;
  fieldErrors?: Record<string, string[]>;
  /** Turnos/instancias en conflicto, solo presente cuando code === "CONFLICT". */
  conflicts?: unknown[];
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: SchedulingErrorShape };

export function ok<T>(data: T): Result<T> {
  return { ok: true, data };
}

export function err(
  code: SchedulingErrorCode,
  message: string,
  extra?: { fieldErrors?: Record<string, string[]>; conflicts?: unknown[] }
): Result<never> {
  return {
    ok: false,
    error: { code, message, fieldErrors: extra?.fieldErrors, conflicts: extra?.conflicts },
  };
}
