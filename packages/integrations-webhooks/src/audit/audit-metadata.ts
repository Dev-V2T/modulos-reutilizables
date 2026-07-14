/**
 * Helpers de masking para metadata de auditoría — nunca se audita un
 * secreto completo (key de API, secreto de webhook), siguiendo el mismo
 * criterio que `maskEmail`/`maskPhone` en `@modulos/notifications`.
 */

/** Da vuelta `smx_live_ab12cd34...` en `smx_live_ab12****` — igual al prefijo público, nunca más. */
export function maskApiKeyForAudit(keyPrefix: string): string {
  return `${keyPrefix}****`;
}

/** Nunca se loguea `secret` completo de una suscripción/fuente — solo si existe o no y su longitud. */
export function maskWebhookSecretForAudit(secret: string): string {
  return `<secret:${secret.length}b>`;
}
