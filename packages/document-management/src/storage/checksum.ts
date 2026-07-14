import { createHash } from "node:crypto";

/**
 * Pura, implementada: SHA-256 en hex de un buffer completo. Usa
 * `node:crypto` (mismo criterio que `@modulos/notifications/src/core/idempotency.ts`
 * y `@modulos/user-management/src/invitations/token.ts` en este monorepo —
 * no la Web Crypto API global, para no depender de tipos DOM ausentes en
 * este `tsconfig` (`lib: ["ES2022"]`, sin `"DOM"`)).
 *
 * Limitación conocida (ver README, "Limitaciones conocidas"): requiere
 * tener el archivo COMPLETO en memoria como `Uint8Array` — no soporta
 * streaming/hashing incremental. Para archivos grandes (varias decenas de
 * MB+), el módulo consumidor debería considerar calcular el checksum en un
 * worker o aceptar el costo de memoria; este helper no lo resuelve.
 */
export function computeSha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}
