/**
 * Tipos principales de `@modulos/integrations-webhooks`. Los tipos de detalle
 * de cada subsistema viven junto a su implementación (`api-keys/`,
 * `rate-limit/`, `webhooks-in/`, `webhooks-out/`) y se reexportan acá para
 * que exista un único punto de entrada de lectura rápida.
 */

/**
 * Un scope es un string plano, ej. "contacts:read", "invoices:write",
 * "webhooks:manage" — mismo criterio que `ActionRef` en
 * `@modulos/security-core/authz` (string abierto, no un enum cerrado):
 * agregar un scope nuevo nunca requiere tocar un tipo compartido de este
 * paquete. La CONVENCIÓN recomendada (no forzada por el tipo) es
 * "recurso:accion", documentada en el README.
 *
 * No es casualidad que tenga la misma forma que `ActionRef`: un scope de API
 * key se usa exactamente como un permiso de `Subject.permissions` (ver
 * `security/api-key-auth.ts`) — es la pieza central de la integración con
 * security-core (README §"Integración con security-core").
 */
export type Scope = string;

export type ApiKeyEnvironment = "live" | "test";
export type ApiKeyStatus = "active" | "revoked";

/**
 * Registro persistido de una API key. NUNCA contiene el secreto en texto
 * plano — `keyHash` es el único material criptográfico guardado (ver
 * `api-keys/hashing.ts`). `keyPrefix` es seguro de mostrar/loguear: identifica
 * la key sin revelar el secreto.
 */
export interface ApiKeyRecord {
  id: string;
  tenantId: string;
  name: string;
  keyPrefix: string;
  keyHash: string;
  /** Nunca vacío: `generateApiKey()` rechaza `scopes: []` (ver api-keys/generate.ts). */
  scopes: readonly Scope[];
  /** `null` = usa el default global del rate limiter (ver rate-limit/). */
  rateLimitPerMinute: number | null;
  status: ApiKeyStatus;
  createdAt: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
  /** `Subject.id` de quien generó la key (usuario humano autenticado). */
  createdBy: string;
}

/**
 * Devuelto SOLO por `generateApiKey()`, en el momento de creación.
 * `plaintextKey` debe mostrarse al usuario una única vez y nunca
 * persistirse en ningún lado del lado del servidor — ese es precisamente el
 * motivo de ser de `keyHash` en `ApiKeyRecord`.
 */
export interface IssuedApiKey {
  record: ApiKeyRecord;
  plaintextKey: string;
}

export type WebhookSubscriptionStatus = "active" | "paused" | "revoked";

/** Suscripción de un cliente a webhooks SALIENTES (nosotros → su endpoint). */
export interface WebhookSubscription {
  id: string;
  tenantId: string;
  url: string;
  /**
   * Secreto compartido usado para firmar cada entrega. A diferencia de
   * `ApiKeyRecord.keyHash`, esto NO puede ser un hash unidireccional: cada
   * entrega necesita recomputar la firma HMAC, lo que exige el secreto en
   * texto plano en el momento de firmar (ver README, decisión sobre
   * cifrado at-rest vs. hashing).
   */
  secret: string;
  eventTypes: readonly string[];
  status: WebhookSubscriptionStatus;
  createdAt: string;
}

/** Evento de negocio que dispara una entrega de webhook saliente. */
export interface WebhookEventPayload<T = unknown> {
  id: string;
  type: string;
  occurredAt: string;
  tenantId: string;
  data: T;
}

export type WebhookDeliveryStatus = "pending" | "succeeded" | "failed" | "exhausted";

/** Registro (append-only) de un intento de entrega saliente. */
export interface WebhookDelivery {
  id: string;
  subscriptionId: string;
  eventId: string;
  attempt: number;
  status: WebhookDeliveryStatus;
  httpStatus: number | null;
  nextRetryAt: string | null;
  createdAt: string;
}

/** Fuente autorizada a mandarnos webhooks ENTRANTES (su sistema → nosotros). */
export interface IncomingWebhookSource {
  id: string;
  tenantId: string;
  name: string;
  /** Igual que WebhookSubscription.secret: texto plano en runtime, cifrado at-rest. */
  secret: string;
  /** Ventana de tolerancia anti-replay en segundos. Default recomendado: 300. */
  toleranceSeconds: number;
}

export type RateLimitDecision = {
  allowed: boolean;
  /** Cantidad estimada de requests que todavía caben en la ventana actual. */
  remaining: number;
  limit: number;
  /** ISO 8601: cuándo se libera la ventana actual. */
  resetAt: string;
};
