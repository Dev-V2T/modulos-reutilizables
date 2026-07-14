import type { SubjectId } from "../types.js";

/**
 * Propósito del tratamiento de datos para el que se pide/registra
 * consentimiento (ej. envío de comunicaciones de marketing). Mismo criterio
 * que `ActionRef` en `security-core`/`Channel` en `notifications`: `string`
 * abierto, no un enum cerrado — agregar un propósito nuevo nunca implica
 * tocar un tipo compartido.
 *
 * IMPORTANTE (ver README §"Decisiones y supuestos"): este módulo modela
 * ÚNICAMENTE propósitos que requieren consentimiento explícito (ej.
 * marketing). Comunicaciones transaccionales (recuperación de contraseña,
 * confirmación de compra, aviso de seguridad) se consideran, por práctica
 * estándar, exentas de esta gate — se envían siempre, sin consultar
 * `isGranted()`. Es responsabilidad de la app consumidora no llamar a
 * `isGranted()` antes de una transaccional.
 */
export type ConsentPurpose = "marketing_email" | "marketing_sms" | "product_updates" | "analytics" | (string & {});

/** Canal de comunicación al que aplica el consentimiento. Mismo criterio de
 * apertura que `ConsentPurpose`. */
export type ConsentChannel = "email" | "sms" | "push" | "in_app" | (string & {});

export type ConsentStatus = "granted" | "revoked";

/**
 * Origen del cambio de estado, para trazabilidad ("consent receipt"):
 * - `self_service`: el propio titular cambió su preferencia (ej. un toggle
 *   en su perfil, o un link de "darse de baja" en un email).
 * - `admin`: un operador con permiso elevado lo cambió en su nombre (ej.
 *   soporte procesando un pedido por teléfono).
 * - `import`: migración/carga masiva desde un sistema externo.
 * - `implied_legitimate_interest`: NO es un consentimiento real — se usa
 *   para dejar constancia explícita de que cierta comunicación se envía
 *   bajo una base legal distinta al consentimiento (ej. interés legítimo),
 *   de forma que quede auditado el razonamiento aunque no haya un opt-in.
 */
export type ConsentSource = "self_service" | "admin" | "import" | "implied_legitimate_interest";

export interface ConsentRecord {
  subjectId: SubjectId;
  purpose: ConsentPurpose;
  channel: ConsentChannel;
  status: ConsentStatus;
  source: ConsentSource;
  /** ISO 8601 del momento en que se registró ESTE estado (no de la primera
   * vez que se otorgó consentimiento históricamente). */
  recordedAt: string;
  /** Versión de la política de privacidad/términos vigente al momento del
   * consentimiento. Práctica recomendada ("consent receipt" auditable): sin
   * esto no se puede probar bajo qué texto legal se obtuvo un opt-in dado si
   * la política cambia más adelante. Opcional porque no todo cambio de
   * estado (ej. un opt-out) necesariamente referencia una versión de
   * política. */
  policyVersion?: string;
}
