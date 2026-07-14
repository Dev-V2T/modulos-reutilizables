/**
 * Enmascara un email conservando la primera letra del local-part y el
 * dominio completo (ej. "jane.doe@example.com" -> "j***@example.com"), para que
 * el audit log sirva para trazabilidad sin almacenar el email completo de un
 * destinatario en texto plano (ver README §"Decisiones y supuestos": la
 * auditoría de `notifications` NUNCA incluye `datos` de la plantilla ni el
 * destinatario completo, solo esta forma enmascarada).
 */
export function maskEmail(email: string): string {
  const at = email.indexOf("@");
  if (at <= 0) return "***";
  return `${email.slice(0, 1)}***${email.slice(at)}`;
}

/** Enmascara un teléfono dejando solo los últimos 2 dígitos visibles. */
export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length <= 2) return "**";
  return `***${digits.slice(-2)}`;
}

export interface AuditableSendOutcome {
  plantillaId: string;
  canal: string;
  estado: "enviado" | "en_cola" | "deduplicado" | "fallido";
  proveedorId?: string;
  intentos: number;
  huboFallback: boolean;
  cadenaIntentada: string[];
  exito: boolean;
  destinatario?: { email?: string; telefono?: string; userId?: string };
  metadataExtra?: Record<string, unknown>;
}

/**
 * Construye la metadata de auditoría para un `enviar()`. Deliberadamente
 * NUNCA incluye `datos` de la plantilla (puede llevar PII/info de negocio
 * arbitraria) ni el destinatario sin enmascarar — ver README. `metadataExtra`
 * (provisto por el módulo consumidor vía `EnviarOpts.metadata`) se agrega tal
 * cual: es responsabilidad del módulo consumidor no filtrar PII ahí.
 */
export function buildAuditMetadata(outcome: AuditableSendOutcome): Record<string, unknown> {
  const destinatarioEnmascarado: Record<string, string> = {};
  if (outcome.destinatario?.userId) destinatarioEnmascarado.userId = outcome.destinatario.userId;
  if (outcome.destinatario?.email) destinatarioEnmascarado.email = maskEmail(outcome.destinatario.email);
  if (outcome.destinatario?.telefono) destinatarioEnmascarado.telefono = maskPhone(outcome.destinatario.telefono);

  // `metadataExtra` se spreadea PRIMERO a propósito: los campos calculados
  // más abajo (estado/exito/destinatario enmascarado/etc.) deben ganar
  // siempre que haya colisión de nombre. Si el spread fuera al final, una
  // `metadataExtra` que trajera por accidente (o adrede) una clave como
  // `destinatario` o `estado` podría pisar el destinatario YA enmascarado
  // con el objeto sin enmascarar del consumidor, o falsear `exito`/`estado`
  // en el audit log — exactamente lo que el masking de PII de esta función
  // existe para evitar. `metadataExtra` solo debe poder AGREGAR claves
  // nuevas, nunca sobreescribir las que este módulo ya calculó.
  return {
    ...(outcome.metadataExtra ?? {}),
    plantillaId: outcome.plantillaId,
    canal: outcome.canal,
    estado: outcome.estado,
    proveedorId: outcome.proveedorId,
    intentos: outcome.intentos,
    huboFallback: outcome.huboFallback,
    cadenaIntentada: outcome.cadenaIntentada,
    exito: outcome.exito,
    destinatario: destinatarioEnmascarado,
  };
}
