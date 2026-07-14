/**
 * `Channel` es un string abierto con autocompletado para los tres canales
 * conocidos ("string & {}" es el truco estándar de TS para lograr esto: un
 * literal union que sigue aceptando cualquier otro string sin degradar a
 * `string` puro y perder el autocompletado). Es la misma filosofía que
 * `ActionRef = string` en `@modulos/security-core`: agregar un canal nuevo
 * (whatsapp, webhook interno, slack...) nunca requiere tocar un enum acá.
 */
export type Channel = "email" | "sms" | "push" | (string & {});

/**
 * Destinatario de una notificación. Ningún campo es obligatorio a este nivel:
 * cada `TemplateDefinition` fija un `channel`, y cada adapter valida en runtime
 * que el campo que necesita (`email`/`telefono`/`pushToken`) esté presente —
 * ver `NotificationSendError` en `adapters/types.ts`.
 */
export interface Destinatario {
  /** Id del usuario/entidad destino, si existe. Se usa como parte de la
   * idempotency key por defecto y nunca se loguea en texto plano en auditoría. */
  userId?: string;
  email?: string;
  telefono?: string;
  pushToken?: string;
  /** Locale para `render()`; ver `TemplateDefinition.render`. */
  locale?: string;
}

export interface EnviarOpts {
  /**
   * Idempotency key explícita. Si se omite, se deriva determinísticamente de
   * `plantillaId + destinatario + datos` (ver `core/idempotency.ts`,
   * `buildDefaultIdempotencyKey`). Se le agrega siempre el id de la plantilla
   * de este paso de la cadena como sufijo, así una fallback nunca queda
   * deduplicada por la key del intento principal.
   */
  idempotencyKey?: string;
  /**
   * Ids de plantillas de fallback, intentadas en orden si la anterior agota
   * sus reintentos sin éxito (ej. `push` -> `sms`). Cada una puede apuntar a
   * un canal y un `schema` de datos distintos: `datos` se valida de nuevo por
   * cada plantilla de la cadena.
   */
  fallback?: string[];
  /** Metadata NO sensible adicional para el audit log (nunca incluir PII acá). */
  metadata?: Record<string, unknown>;
  /** Override puntual del locale para `render()`. Si se omite, se usa
   * `destinatario.locale`. */
  locale?: string;
  /** Quién dispara el envío, a efectos de auditoría. Default: `"system"` — ver
   * README §"Decisiones y supuestos" (la mayoría de los envíos son disparados
   * por lógica de servidor/colas, no por un `Subject` autenticado puntual). */
  actorId?: string;
  /** TTL de la idempotencia en ms. Default: 24h (misma ventana que documenta
   * Resend para sus propias Idempotency-Keys). */
  ttlIdempotenciaMs?: number;
}

export interface EnviarOutput {
  plantillaId: string;
  canal: Channel;
  estado: "enviado" | "en_cola" | "deduplicado";
  proveedorId?: string;
  /** Intentos de red efectivamente usados para ESTA plantilla (0 si se dedujo por idempotencia). */
  intentos: number;
  /** true si se tuvo que recurrir a algún elemento de `opts.fallback` para lograr el envío. */
  huboFallback: boolean;
}
