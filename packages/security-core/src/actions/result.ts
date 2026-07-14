/**
 * Result<T> es obligatorio únicamente en el borde exportado de
 * authedAction() — el punto que efectivamente cruza al cliente y cuyo
 * fallo es rutinario (credenciales inválidas, permiso denegado,
 * validación). El código interno del paquete puede lanzar normalmente;
 * ningún otro módulo debe reimplementar su propio wrapping de Result (ver
 * documento de diseño §3.3).
 */
export type ErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "MFA_REQUIRED"
  | "VALIDATION_ERROR"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "ORIGIN_MISMATCH"
  | "INTERNAL_ERROR";

export interface AppErrorShape {
  code: ErrorCode;
  message: string;
  fieldErrors?: Record<string, string[]>;
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: AppErrorShape };

export function ok<T>(data: T): Result<T> {
  return { ok: true, data };
}

export function err(
  code: ErrorCode,
  message: string,
  fieldErrors?: Record<string, string[]>
): Result<never> {
  return { ok: false, error: { code, message, fieldErrors } };
}

/** Type guard: filtra un array de Result<T> a solo los exitosos, con tipado correcto. */
export function isOk<T>(result: Result<T>): result is { ok: true; data: T } {
  return result.ok;
}
