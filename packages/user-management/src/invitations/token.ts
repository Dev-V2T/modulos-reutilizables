import { randomBytes, createHash, timingSafeEqual } from "node:crypto";

/**
 * Generación/verificación del token de invitación. Implementado completo
 * (no como stub) por el mismo criterio que `storage/secure-upload.ts` en
 * `security-core`: es lógica pequeña, autocontenida y de alto impacto en
 * seguridad si se deja a medio hacer — dejarla como pseudocódigo sería más
 * riesgoso que simplemente resolverla bien acá.
 *
 * Patrón: el token en claro se genera una sola vez, se manda por email, y
 * NUNCA se persiste. Lo que se guarda en `Invitation.tokenHash` es un
 * SHA-256 del token. Al aceptar la invitación, se vuelve a hashear el token
 * recibido y se compara contra `tokenHash` en tiempo constante
 * (`timingSafeEqual`) — nunca con `===`, para no filtrar por timing cuánto
 * del hash coincide.
 *
 * Es exactamente el mismo patrón que "reset password token"/"email
 * verification token" en cualquier guía de auth (ver también el patrón de
 * "hashed API key" documentado para `integrations-webhooks` en este mismo
 * monorepo) — no es específico de invitaciones, pero vive acá porque es el
 * único lugar de `user-management` que lo necesita.
 */

const TOKEN_BYTES = 32; // 256 bits de entropía — igual orden que un session token

/** Token en claro, URL-safe (base64url), para incluir en el link del email.
 * Se calcula con `randomBytes` (CSPRNG), nunca `Math.random()`. */
export function generateInvitationToken(): string {
  return randomBytes(TOKEN_BYTES).toString("base64url");
}

/** Hash determinístico del token, para guardar en `Invitation.tokenHash`.
 * SHA-256 alcanza acá (a diferencia de un password): el input ya tiene 256
 * bits de entropía propia, no hace falta un KDF costoso tipo bcrypt/argon2
 * pensado para resistir fuerza bruta sobre inputs de baja entropía humana. */
export function hashInvitationToken(rawToken: string): string {
  return createHash("sha256").update(rawToken, "utf8").digest("hex");
}

/** Compara el token recibido (ej. desde el query param del link aceptado)
 * contra el hash guardado, en tiempo constante. Devuelve `false` ante
 * cualquier error de formato (nunca lanza) — un link inválido es
 * simplemente "no matchea", no una excepción a propagar. */
export function verifyInvitationToken(rawToken: string, storedHash: string): boolean {
  try {
    const candidateHash = hashInvitationToken(rawToken);
    const a = Buffer.from(candidateHash, "hex");
    const b = Buffer.from(storedHash, "hex");
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

/** Ventana de validez por defecto de una invitación: 7 días — el valor más
 * citado en guías de onboarding B2B (ver README, fuentes). Configurable por
 * invocación; este es solo el default. */
export const DEFAULT_INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function computeExpiresAt(now: Date = new Date(), ttlMs: number = DEFAULT_INVITATION_TTL_MS): string {
  return new Date(now.getTime() + ttlMs).toISOString();
}

export function isInvitationExpired(expiresAt: string, now: Date = new Date()): boolean {
  const expiry = new Date(expiresAt).getTime();
  if (Number.isNaN(expiry)) return true; // fecha corrupta -> tratar como expirada (deny-by-default)
  return now.getTime() >= expiry;
}
