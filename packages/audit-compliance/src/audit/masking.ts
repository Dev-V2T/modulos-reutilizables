/**
 * Utilidades de enmascarado de PII, para que el código consumidor las use al
 * construir su propia `auditMetadata`/logs relacionados con compliance (ej.
 * en un `ExportableResource.collect` o al loguear el resultado de un
 * `runRetentionSweep`) sin reinventar el criterio de enmascarado en cada
 * lugar. Mismo criterio que `maskEmail`/`maskPhone` de
 * `@modulos/notifications` (`src/audit/audit-metadata.ts`) — se reimplementa
 * acá en vez de importarlo de `notifications` para no crear una dependencia
 * cruzada entre dos paquetes de dominios distintos por dos funciones triviales
 * (ver README §"Decisiones y supuestos").
 */

/** "jane.doe@example.com" -> "j***@example.com" */
export function maskEmail(email: string): string {
  const at = email.indexOf("@");
  if (at <= 0) return "***";
  return `${email.slice(0, 1)}***${email.slice(at)}`;
}

/** Deja solo los últimos 2 dígitos visibles. */
export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length <= 2) return "**";
  return `***${digits.slice(-2)}`;
}

/** Enmascara un identificador opaco (ej. un UUID) dejando el prefijo visible
 * para trazabilidad en logs humanos sin exponer el valor completo. */
export function maskIdentifier(id: string, visibleChars = 8): string {
  if (id.length <= visibleChars) return id;
  return `${id.slice(0, visibleChars)}…`;
}
