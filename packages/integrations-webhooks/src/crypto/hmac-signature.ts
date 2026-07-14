import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Esquema de firma compartido por webhooks-in (verificar lo que llega) y
 * webhooks-out (firmar lo que se envía). Es DELIBERADAMENTE el mismo módulo
 * para ambos casos: security-core ya documentó (ver notifications/README,
 * "Decisiones", punto 9) que dos copias de la misma lógica de seguridad
 * divergen con el tiempo. Acá solo hay una implementación de "firmar" y
 * "verificar" — ambas direcciones la comparten.
 *
 * Formato de header, inspirado deliberadamente en el de Stripe
 * (`Stripe-Signature: t=<timestamp>,v1=<hmac>`), un esquema público y muy
 * revisado: "t=<unix-seconds>,v1=<hex hmac-sha256 de "timestamp.payload">".
 * Ver README §"Investigación previa" para las fuentes consultadas.
 */

const ALGORITHM = "sha256";

export interface SignedHeaderParts {
  timestamp: number;
  signature: string;
}

export type SignatureVerification =
  | { ok: true }
  | {
      ok: false;
      reason: "MALFORMED_HEADER" | "INVALID_SIGNATURE" | "TIMESTAMP_OUT_OF_TOLERANCE";
    };

function computeSignature(rawPayload: string, secret: string, timestamp: number): string {
  return createHmac(ALGORITHM, secret).update(`${timestamp}.${rawPayload}`).digest("hex");
}

/**
 * Construye el header de firma para un envío saliente. `timestamp` es
 * inyectable solo para tests determinísticos; en producción se usa
 * `Date.now()` truncado a segundos.
 */
export function buildSignedHeader(
  rawPayload: string,
  secret: string,
  timestamp: number = Math.floor(Date.now() / 1000)
): string {
  const signature = computeSignature(rawPayload, secret, timestamp);
  return `t=${timestamp},v1=${signature}`;
}

function parseHeader(header: string): SignedHeaderParts | undefined {
  const entries = header.split(",").map((kv) => {
    const idx = kv.indexOf("=");
    return idx === -1 ? [kv, ""] : [kv.slice(0, idx), kv.slice(idx + 1)];
  });
  const map = Object.fromEntries(entries);
  const timestamp = Number(map["t"]);
  const signature = map["v1"];

  if (!Number.isFinite(timestamp) || !signature) {
    return undefined;
  }
  return { timestamp, signature };
}

/**
 * Verifica un header de firma contra el payload CRUDO (string tal cual
 * llegó por la red, antes de cualquier JSON.parse — ver README, decisión
 * sobre leer el body crudo en el Route Handler). Nunca falla abierto: toda
 * rama de error explícita devuelve `ok:false` con una razón, nunca lanza.
 *
 * `toleranceSeconds` por defecto: 300 (5 minutos), el valor típicamente
 * recomendado para ventanas anti-replay (ver fuentes en README).
 */
export function verifySignedHeader(
  rawPayload: string,
  header: string,
  secret: string,
  toleranceSeconds = 300,
  now: number = Math.floor(Date.now() / 1000)
): SignatureVerification {
  const parts = parseHeader(header);
  if (!parts) {
    return { ok: false, reason: "MALFORMED_HEADER" };
  }

  if (Math.abs(now - parts.timestamp) > toleranceSeconds) {
    return { ok: false, reason: "TIMESTAMP_OUT_OF_TOLERANCE" };
  }

  const expected = computeSignature(rawPayload, secret, parts.timestamp);
  const expectedBuf = Buffer.from(expected, "hex");
  const actualBuf = Buffer.from(parts.signature, "hex");

  // Comparación de tiempo constante: nunca comparar firmas con === ni con
  // Buffer.compare (ambos permiten un side-channel de timing). Además, las
  // longitudes se comparan ANTES de llamar a timingSafeEqual porque esa
  // función lanza si los buffers no son del mismo tamaño.
  if (expectedBuf.length !== actualBuf.length || !timingSafeEqual(expectedBuf, actualBuf)) {
    return { ok: false, reason: "INVALID_SIGNATURE" };
  }

  return { ok: true };
}
