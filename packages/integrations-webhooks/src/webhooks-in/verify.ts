import type { SignatureVerification } from "../crypto/hmac-signature.js";
import { verifySignedHeader } from "../crypto/hmac-signature.js";
import type { IncomingWebhookSource } from "../types.js";

/**
 * Verifica un webhook entrante (de un cliente hacia SuperMix CRM) contra el
 * secreto compartido de su `IncomingWebhookSource`. `rawBody` DEBE ser el
 * cuerpo crudo del request (string, antes de cualquier `JSON.parse` — ver
 * README §"Leer el body crudo") — cualquier transformación de
 * whitespace/orden de campos invalida la firma.
 *
 * No lanza: `MALFORMED_HEADER` cubre tanto un header ausente como uno con
 * formato inesperado.
 */
export function verifyIncomingWebhook(
  rawBody: string,
  signatureHeader: string | null,
  source: Pick<IncomingWebhookSource, "secret" | "toleranceSeconds">,
  now?: number
): SignatureVerification {
  if (!signatureHeader) {
    return { ok: false, reason: "MALFORMED_HEADER" };
  }
  return verifySignedHeader(rawBody, signatureHeader, source.secret, source.toleranceSeconds, now);
}
