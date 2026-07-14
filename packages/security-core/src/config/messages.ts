import type { ErrorCode } from "../actions/result.js";

/**
 * Mensajes de usuario para cada ErrorCode. Español neutral como default (el
 * caso de uso original del template de referencia es Argentina, Ley
 * 25.326), pero completamente reemplazable: la app consumidora puede
 * construir su propia tabla con overrideErrorMessages() sin tocar el
 * paquete ni forzar un sistema de i18n completo que nadie pidió.
 *
 * Nota de ubicación: este archivo vive en config/ y no en actions/ (donde
 * está AppError) para que la app consumidora pueda importar y sobreescribir
 * mensajes sin arrastrar el resto del módulo de acciones. Es una desviación
 * menor de la lista de archivos del documento de diseño, documentada acá y
 * en el README bajo "Decisiones y supuestos".
 */
export const ERROR_MESSAGES: Record<ErrorCode, string> = {
  UNAUTHENTICATED: "Debés iniciar sesión para continuar.",
  FORBIDDEN: "No tenés permiso para realizar esta acción.",
  MFA_REQUIRED: "Esta acción requiere verificación de dos factores reciente.",
  VALIDATION_ERROR: "Los datos enviados no son válidos.",
  NOT_FOUND: "No se encontró el recurso solicitado.",
  CONFLICT: "La operación entra en conflicto con datos existentes.",
  RATE_LIMITED: "Demasiados intentos. Probá de nuevo en unos minutos.",
  ORIGIN_MISMATCH:
    "La solicitud no pudo validarse por su origen. Recargá la página e intentá de nuevo.",
  INTERNAL_ERROR: "Ocurrió un error inesperado. Intentá de nuevo más tarde.",
};

/** Devuelve una tabla de mensajes con overrides puntuales, sin mutar ERROR_MESSAGES. */
export function overrideErrorMessages(
  overrides: Partial<Record<ErrorCode, string>>
): Record<ErrorCode, string> {
  return { ...ERROR_MESSAGES, ...overrides };
}
