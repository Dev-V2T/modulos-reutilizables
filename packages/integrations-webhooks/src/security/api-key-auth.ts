import "server-only";
import type { Subject } from "@modulos/security-core/authz";
import type { AuditSink } from "@modulos/security-core/audit";
import type { ApiKeyStore } from "../api-keys/store.js";
import type { RateLimiterStore } from "../rate-limit/store.js";
import type { Scope } from "../types.js";

export interface ApiKeyAuthConfig {
  apiKeyStore: ApiKeyStore;
  rateLimiterStore: RateLimiterStore;
  auditSink: AuditSink;
  /** Rate limit por defecto si `ApiKeyRecord.rateLimitPerMinute` es `null`. */
  defaultRateLimitPerMinute: number;
}

/**
 * STUB — wrapper para exponer un Next.js Route Handler autenticado por API
 * key (uso típico: `app/api/v1/contacts/route.ts`, consumido por
 * integraciones externas, no por el navegador del usuario). Implementación
 * real pendiente (ver README §"Alcance de este esqueleto"). Comportamiento
 * previsto, 6 pasos — deliberadamente el mismo espíritu que
 * `authedAction()` de security-core, adaptado a Route Handlers HTTP en vez
 * de Server Actions:
 *
 * 1. Extraer `Authorization: Bearer <key>` del request. Sin header o
 *    formato inválido → 401 inmediato, sin tocar el store.
 * 2. `resolveApiKey(fullKey, config.apiKeyStore)` (api-keys/store.ts). Deny
 *    by default en cualquier `ok:false` → 401 (nunca distinguir en la
 *    respuesta HTTP si fue "no encontrada" vs. "secreto incorrecto" — ese
 *    detalle solo va a auditoría interna, nunca al caller).
 * 3. Rate limit: `createSlidingWindowRateLimiter(config.rateLimiterStore)`
 *    con `record.rateLimitPerMinute ?? config.defaultRateLimitPerMinute`,
 *    keyed por `record.id` (nunca por IP sola — la key ya es una identidad
 *    más fuerte). Excedido → 429 con header `Retry-After`.
 * 4. Construir un `Subject` sintético a partir del `ApiKeyRecord`:
 *    `{ id: "apikey:" + record.id, email: null, permissions: record.scopes,
 *    roles: [], aal: null, aalAuthenticatedAt: null }` — ESTE es el punto
 *    central de integración con security-core (ver README
 *    §"Integración con security-core"): de acá en más, `can(subject,
 *    action, resource)` de `@modulos/security-core/authz` funciona
 *    exactamente igual que para un usuario humano autenticado, sin
 *    ninguna rama especial en `policy-engine.ts`.
 * 5. Ejecutar `handler(request, subject)`, dejando que el propio handler
 *    llame a `can()` para la acción concreta (mismo criterio que
 *    `authedAction()`: la autorización de grano fino es responsabilidad de
 *    la config de la acción, no de este wrapper genérico).
 * 6. Auditar el request (fire-and-forget, `action: "api-key.request"`,
 *    `actorId: subject.id`) y `touchLastUsed(record.id, ...)` de forma
 *    best-effort (nunca bloquear ni fallar la respuesta por un error acá).
 */
export function withApiKeyAuth<TOutput>(
  _config: ApiKeyAuthConfig,
  _handler: (request: Request, subject: Subject) => Promise<TOutput>
): (request: Request) => Promise<Response> {
  return async (_request: Request): Promise<Response> => {
    throw new Error(
      "withApiKeyAuth: no implementado en este esqueleto (ver README, §Alcance de este esqueleto)."
    );
  };
}

export type { Scope };
