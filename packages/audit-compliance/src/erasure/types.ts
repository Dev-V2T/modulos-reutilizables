import type { SubjectId } from "../types.js";

/**
 * Describe cómo recolectar los datos personales de un titular desde un
 * origen de datos concreto (una tabla, un servicio externo, etc.), para el
 * export de "derecho de acceso"/DSAR. Un `ExportableResource` por cada
 * origen que la app consumidora quiera incluir en el export — este paquete
 * no sabe nada de tablas/columnas reales, solo orquesta.
 */
export interface ExportableResource {
  resourceType: string;
  /** Debe devolver un array de "filas" planas (posiblemente vacío si el
   * titular no tiene datos en este origen) — nunca `undefined`/lanzar por la
   * sola ausencia de datos. */
  collect: (subjectId: SubjectId) => Promise<Record<string, unknown>[]>;
}

export interface DataExportBundle {
  subjectId: SubjectId;
  generatedAt: string;
  resources: Record<string, Record<string, unknown>[]>;
}

/**
 * Describe cómo borrar/anonimizar los datos personales de un titular en un
 * origen de datos concreto, para "derecho al olvido"/erasure (GDPR Art. 17).
 */
export interface ErasableResource {
  resourceType: string;
  /**
   * `true` si existe una obligación de conservación activa para este
   * titular en este origen (ej. facturación con retención fiscal
   * obligatoria, litigio activo) — excepción reconocida por el Art. 17(3)
   * GDPR al derecho de borrado. Si se omite, se asume `false` (sin legal
   * hold) para ese origen.
   */
  hasLegalHold?: (subjectId: SubjectId) => Promise<boolean>;
  /** Borrado/anonimizado real cuando NO hay legal hold activo. */
  erase: (subjectId: SubjectId) => Promise<{ affected: number }>;
  /**
   * Acción alternativa cuando SÍ hay legal hold activo: anonimizar en vez de
   * borrar (conservar la obligación legal, pero quitar lo identificable que
   * no sea estrictamente necesario para esa obligación). Si se omite y hay
   * legal hold, el origen se SALTEA por completo (nunca se fuerza un borrado
   * que violaría la obligación legal) — ver `ErasureOutcome.action:
   * "skipped_legal_hold"`.
   */
  anonymize?: (subjectId: SubjectId) => Promise<{ affected: number }>;
}

export type ErasureAction = "erased" | "anonymized" | "skipped_legal_hold" | "error";

export interface ErasureOutcome {
  resourceType: string;
  action: ErasureAction;
  affected: number;
  message?: string;
}

export interface ErasureResult {
  subjectId: SubjectId;
  requestedAt: string;
  outcomes: ErasureOutcome[];
}
