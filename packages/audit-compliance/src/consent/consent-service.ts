import type { AuditSink } from "@modulos/security-core/audit";
import type { SubjectId } from "../types.js";
import type { ConsentChannel, ConsentPurpose, ConsentRecord, ConsentSource, ConsentStatus } from "./types.js";
import type { ConsentStore } from "./consent-store.js";

export interface ConsentServiceConfig {
  store: ConsentStore;
  /** El AuditSink REAL de `@modulos/security-core` (nunca una reimplementación
   * propia — ver README §"Decisiones y supuestos", punto 1). */
  auditSink: AuditSink;
}

export interface SetConsentInput {
  subjectId: SubjectId;
  purpose: ConsentPurpose;
  channel: ConsentChannel;
  status: ConsentStatus;
  source: ConsentSource;
  policyVersion?: string;
  /** Quién ejecuta el cambio, para el `actorId` de auditoría. Por defecto
   * `subjectId` (el titular actuando sobre sí mismo). En un cambio hecho por
   * un operador (`source: "admin"`) debe pasarse el id REAL del operador —
   * el wrapper de `security/consent-actions.ts` ya lo hace automáticamente
   * con `subject.id`. */
  actorId?: SubjectId;
  now?: Date;
}

export interface ConsentService {
  setConsent(input: SetConsentInput): Promise<ConsentRecord>;
  /**
   * `true` únicamente si el ÚLTIMO registro para (subjectId, purpose,
   * channel) es `status: "granted"`. Ausencia total de registro se trata
   * como NO otorgado (deny-by-default, mismo criterio que `can()` de
   * security-core: cualquier ambigüedad se resuelve como "no") — nunca se
   * asume opt-in implícito para un propósito que requiere consentimiento
   * explícito.
   */
  isGranted(subjectId: SubjectId, purpose: ConsentPurpose, channel: ConsentChannel): Promise<boolean>;
  listConsents(subjectId: SubjectId): Promise<ConsentRecord[]>;
}

/**
 * Orquesta consentimientos: persiste vía `ConsentStore` (provista por la app
 * consumidora) y audita CADA cambio de estado vía el `AuditSink` real de
 * `security-core` — nunca escribe su propio log paralelo. No valida `input`
 * con Zod acá: la validación de borde vive en `security/consent-actions.ts`,
 * que es el único punto de entrada pensado para input no confiable (mismo
 * criterio que `security-core`: el código interno del paquete puede confiar
 * en sus tipos, Zod solo gatea la frontera con el cliente).
 */
export function createConsentService(config: ConsentServiceConfig): ConsentService {
  return {
    async setConsent(input: SetConsentInput): Promise<ConsentRecord> {
      const now = input.now ?? new Date();
      const record: ConsentRecord = {
        subjectId: input.subjectId,
        purpose: input.purpose,
        channel: input.channel,
        status: input.status,
        source: input.source,
        recordedAt: now.toISOString(),
        policyVersion: input.policyVersion,
      };

      await config.store.upsert(record);

      // Auditoría no-bloqueante: un fallo del sink nunca debe invalidar un
      // cambio de consentimiento ya persistido (mismo criterio que
      // authedAction()/notifications: el audit log es best-effort respecto
      // de la operación de negocio que lo dispara, nunca al revés).
      void config
        .auditSink({
          actorId: input.actorId ?? input.subjectId,
          action: "consent.set",
          occurredAt: record.recordedAt,
          targetId: input.subjectId,
          metadata: {
            purpose: record.purpose,
            channel: record.channel,
            status: record.status,
            source: record.source,
            policyVersion: record.policyVersion ?? null,
          },
        })
        .catch((auditError: unknown) => {
          // eslint-disable-next-line no-console
          console.error("[audit-compliance:consent] fallo el audit sink", auditError);
        });

      return record;
    },

    async isGranted(subjectId, purpose, channel): Promise<boolean> {
      const record = await config.store.get(subjectId, purpose, channel);
      return record?.status === "granted";
    },

    async listConsents(subjectId): Promise<ConsentRecord[]> {
      return config.store.listBySubject(subjectId);
    },
  };
}
