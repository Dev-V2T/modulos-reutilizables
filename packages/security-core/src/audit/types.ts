export interface AuditEntry {
  actorId: string;
  action: string;
  occurredAt: string; // ISO 8601
  targetId?: string;
  metadata?: Record<string, unknown>;
}

/**
 * Sumidero de auditoría: append-only, nunca bloquea la operación de negocio
 * que lo dispara. authedAction() ya lo invoca como fire-and-forget
 * (`.catch(...)`), pero una implementación de AuditSink que además capture
 * sus propios errores internamente es defensivamente más segura.
 *
 * Es la única costura de auditoría que conoce el wrapper: no sabe que existe
 * Supabase detrás. Permite loguear a un sink en memoria en tests, o mañana
 * hacer dual-write a un sink externo sin tocar action-wrapper.ts.
 */
export type AuditSink = (entry: AuditEntry) => Promise<void>;
