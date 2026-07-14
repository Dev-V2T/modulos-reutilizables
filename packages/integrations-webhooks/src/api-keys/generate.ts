import { randomUUID } from "node:crypto";
import type { ApiKeyEnvironment, ApiKeyRecord, IssuedApiKey, Scope } from "../types.js";
import { buildFullApiKey, generateApiKeySecret, hashApiKeySecret, visiblePrefix } from "./hashing.js";

export interface GenerateApiKeyInput {
  tenantId: string;
  name: string;
  /** Al menos un elemento — ver el throw de abajo. Nunca "*" ni un scope todopoderoso implícito. */
  scopes: readonly Scope[];
  environment?: ApiKeyEnvironment;
  rateLimitPerMinute?: number | null;
  expiresAt?: string | null;
  /** `Subject.id` del usuario humano autenticado que dispara la creación. */
  createdBy: string;
}

/**
 * Emite una API key nueva. Es la ÚNICA función del paquete que ve el
 * secreto en texto plano fuera del momento de verificación — el llamador
 * (una Server Action de administración, gateada por `can()` con un scope
 * de gestión, ej. "api-keys:manage") es responsable de mostrarlo una única
 * vez y de no loguearlo ni persistirlo en texto plano en ningún lado.
 *
 * Guardarropa de seguridad no negociable: rechaza `scopes` vacío. Nunca se
 * emite una key "todopoderosa por default" — el llamador debe declarar
 * explícitamente qué puede hacer.
 */
export function generateApiKey(input: GenerateApiKeyInput): IssuedApiKey {
  if (input.scopes.length === 0) {
    throw new Error(
      "generateApiKey: se requiere al menos un scope explícito. Este paquete nunca emite una API key sin scopes (ver README, Decisiones y supuestos)."
    );
  }

  const environment = input.environment ?? "live";
  const secret = generateApiKeySecret();
  const plaintextKey = buildFullApiKey(environment, secret);

  const record: ApiKeyRecord = {
    id: randomUUID(),
    tenantId: input.tenantId,
    name: input.name,
    keyPrefix: visiblePrefix(plaintextKey),
    keyHash: hashApiKeySecret(plaintextKey),
    scopes: input.scopes,
    rateLimitPerMinute: input.rateLimitPerMinute ?? null,
    status: "active",
    createdAt: new Date().toISOString(),
    expiresAt: input.expiresAt ?? null,
    lastUsedAt: null,
    createdBy: input.createdBy,
  };

  return { record, plaintextKey };
}
