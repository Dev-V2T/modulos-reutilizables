/**
 * Política de retención para un tipo de recurso (ej. "invoices",
 * "support_tickets", "login_attempts"). Este paquete NUNCA asume una tabla o
 * motor de storage concreto: la política solo describe la REGLA, y quién la
 * aplica (`sweep.ts`) recibe los candidatos y ejecuta el borrado/anonimizado
 * a través de callbacks inyectados por la app consumidora (ver
 * `RetentionSweepDeps` en `sweep.ts`).
 */
export interface RetentionPolicy {
  resourceType: string;
  /** Ventana de retención en milisegundos, contada desde `referenceDate` de
   * cada registro (ej. `createdAt`, o `closedAt` para un ticket cerrado). */
  retentionMs: number;
  /**
   * Acción a aplicar cuando un registro vence:
   * - `"delete"`: borrado físico.
   * - `"anonymize"`: se conservan agregados/estadísticas pero se elimina
   *   todo dato identificable (ej. reemplazar email/nombre por un hash o
   *   `null`, mantener el resto de la fila). Preferible a `"delete"` cuando
   *   existe valor analítico/legal en conservar el registro sin PII.
   */
  onExpire: "delete" | "anonymize";
  description?: string;
}

/**
 * Referencia mínima a un registro candidato a evaluación de retención. La
 * app consumidora la construye a partir de su propio storage (ej. una fila
 * de Postgres) — este paquete no sabe nada de columnas ni tablas reales.
 */
export interface RetentionRecordRef {
  id: string;
  resourceType: string;
  /** ISO 8601 del campo de referencia (`createdAt`/`closedAt`/etc. según la
   * política). */
  referenceDate: string;
  /**
   * `true` si este registro puntual tiene una obligación de conservación
   * activa (ej. una factura con retención fiscal obligatoria, un registro
   * bajo litigio) que lo excluye del sweep AUNQUE haya vencido el plazo
   * general de la política. Decisión de diseño (ver README): un legal hold
   * activo SIEMPRE gana sobre la política de retención — este paquete nunca
   * fuerza un borrado que violaría una obligación legal de conservación.
   */
  legalHold?: boolean;
}

export type RetentionKeepReason = "not_due" | "legal_hold" | "invalid_reference_date";

export interface RetentionEvaluation {
  due: RetentionRecordRef[];
  kept: { record: RetentionRecordRef; reason: RetentionKeepReason }[];
}
