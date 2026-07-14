import { ERROR_MESSAGES } from "../config/messages.js";
import type { ErrorCode } from "./result.js";

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly fieldErrors?: Record<string, string[]>;

  constructor(code: ErrorCode, message?: string, fieldErrors?: Record<string, string[]>) {
    super(message ?? ERROR_MESSAGES[code]);
    this.name = "AppError";
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

/**
 * Códigos de error de Postgres relevantes para mapear a Result.
 * Referencia: https://www.postgresql.org/docs/current/errcodes-appendix.html
 */
const PG_UNIQUE_VIOLATION = "23505";
const PG_FOREIGN_KEY_VIOLATION = "23503";
const PG_CHECK_VIOLATION = "23514";
const PG_INSUFFICIENT_PRIVILEGE = "42501";

interface PostgresErrorLike {
  code?: string;
  message?: string;
  details?: string | null;
}

function isPostgresErrorLike(e: unknown): e is PostgresErrorLike {
  return typeof e === "object" && e !== null && "code" in e;
}

/**
 * Convierte una excepción arbitraria (AppError, error de Postgres/PostgREST,
 * o cualquier otra) en un AppError seguro para exponer al cliente. Nunca
 * reexpone `message`/`details` crudos de Postgres — podrían filtrar nombres
 * de tabla/columna o detalles de esquema al cliente.
 */
export function mapPostgresError(e: unknown): AppError {
  if (e instanceof AppError) {
    return e;
  }

  if (isPostgresErrorLike(e)) {
    switch (e.code) {
      case PG_UNIQUE_VIOLATION:
        return new AppError("CONFLICT");
      case PG_FOREIGN_KEY_VIOLATION:
        return new AppError("VALIDATION_ERROR");
      case PG_CHECK_VIOLATION:
        return new AppError("VALIDATION_ERROR");
      case PG_INSUFFICIENT_PRIVILEGE:
        return new AppError("FORBIDDEN");
      default:
        break;
    }
  }

  return new AppError("INTERNAL_ERROR");
}

/**
 * Loguea un error de servidor de forma segura (nunca se envía al cliente).
 * Nunca lanza: el logging no debe poder tumbar la operación que lo dispara.
 */
export function logServerError(context: string, e: unknown): void {
  try {
    // eslint-disable-next-line no-console
    console.error(`[security-core:${context}]`, e);
  } catch {
    // Deliberadamente silencioso: un fallo del propio logger no debe propagarse.
  }
}
