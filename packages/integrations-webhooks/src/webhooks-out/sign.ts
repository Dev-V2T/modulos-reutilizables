import { buildSignedHeader } from "../crypto/hmac-signature.js";

/**
 * Firma un payload saliente. Delgado a propósito: toda la lógica
 * criptográfica vive en `crypto/hmac-signature.ts`, compartida con
 * `webhooks-in/verify.ts` (ver ese archivo para el razonamiento de por qué
 * es un único módulo). El header resultante va en `Webhook-Signature` (ver
 * README §"Estructura de datos" / convención de headers).
 */
export function signOutgoingPayload(rawPayload: string, secret: string, timestamp?: number): string {
  return buildSignedHeader(rawPayload, secret, timestamp);
}
