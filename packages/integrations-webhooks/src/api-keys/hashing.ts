import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { ApiKeyEnvironment } from "../types.js";

/**
 * Cantidad de caracteres del key completo que se guardan/muestran como
 * "prefijo visible" — suficiente para identificar la key en una UI de
 * administración o en logs, insuficiente para reconstruir el secreto
 * (32 bytes de entropía en base64url, muy por fuera de este prefijo).
 */
export const API_KEY_PREFIX_VISIBLE_CHARS = 12;

/** 32 bytes de entropía (256 bits) codificados en base64url. */
export function generateApiKeySecret(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * Compone la key completa que se entrega al cliente. El prefijo
 * `smx_<env>_` sigue la convención de key prefixes recomendada (ver README,
 * "Investigación previa"): identifica de un vistazo si una key filtrada es
 * de test o de producción, y permite que escaneo de secretos (ej. GitHub
 * secret scanning) la reconozca por patrón.
 */
export function buildFullApiKey(environment: ApiKeyEnvironment, secret: string): string {
  return `smx_${environment}_${secret}`;
}

/**
 * Hash unidireccional (SHA-256) de la key completa. Es lo ÚNICO que se
 * persiste — nunca la key en texto plano. SHA-256 simple (no un KDF lento
 * tipo bcrypt/scrypt) es la elección correcta acá porque el "password" es
 * un secreto de 256 bits generado aleatoriamente, no algo con baja entropía
 * elegido por un humano: no hace falta ralentizar el ataque de fuerza
 * bruta con un KDF costoso, porque no hay diccionario que probar.
 */
export function hashApiKeySecret(fullKey: string): string {
  return createHash("sha256").update(fullKey).digest("hex");
}

/** Comparación de tiempo constante entre la key recibida y el hash guardado. */
export function verifyApiKeySecret(fullKey: string, storedHash: string): boolean {
  const candidate = Buffer.from(hashApiKeySecret(fullKey), "hex");
  const stored = Buffer.from(storedHash, "hex");
  return candidate.length === stored.length && timingSafeEqual(candidate, stored);
}

/** Prefijo seguro de guardar/mostrar junto al registro (ver ApiKeyRecord.keyPrefix). */
export function visiblePrefix(fullKey: string): string {
  return fullKey.slice(0, API_KEY_PREFIX_VISIBLE_CHARS);
}
