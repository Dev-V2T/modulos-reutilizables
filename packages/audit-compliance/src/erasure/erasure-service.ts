import type { AuditSink } from "@modulos/security-core/audit";
import type { SubjectId } from "../types.js";
import type { ErasableResource, ErasureOutcome, ErasureResult } from "./types.js";

export interface ErasureServiceConfig {
  resources: ErasableResource[];
  auditSink: AuditSink;
}

export interface ErasePersonalDataOpts {
  actorId?: SubjectId;
  now?: Date;
}

/**
 * Ejecuta el "derecho al olvido"/erasure (GDPR Art. 17) sobre CADA
 * `ErasableResource` configurado, en orden, uno por uno:
 *
 * 1. Si el origen declara `hasLegalHold` y devuelve `true` para este
 *    titular: se anonimiza (si `anonymize` está definido) o se saltea por
 *    completo (`skipped_legal_hold`) — NUNCA se fuerza un `erase()` sobre un
 *    origen con legal hold activo, sin importar la config.
 * 2. Si no hay legal hold (o el origen no lo declara — se asume `false`):
 *    se ejecuta `erase()`.
 * 3. Cualquier excepción de un origen puntual se captura como
 *    `action: "error"` y NO aborta el resto de los orígenes — un fallo
 *    parcial es preferible a dejar el resto de los datos personales sin
 *    procesar por un solo origen caído.
 *
 * El resultado completo (qué se hizo en cada origen, nunca el contenido de
 * los datos borrados) se audita una única vez al final vía el `AuditSink`
 * real de `security-core`.
 */
export async function erasePersonalData(
  subjectId: SubjectId,
  config: ErasureServiceConfig,
  opts: ErasePersonalDataOpts = {}
): Promise<ErasureResult> {
  const now = opts.now ?? new Date();
  const outcomes: ErasureOutcome[] = [];

  for (const resource of config.resources) {
    try {
      const held = resource.hasLegalHold ? await resource.hasLegalHold(subjectId) : false;

      if (held) {
        if (resource.anonymize) {
          const { affected } = await resource.anonymize(subjectId);
          outcomes.push({ resourceType: resource.resourceType, action: "anonymized", affected });
        } else {
          outcomes.push({
            resourceType: resource.resourceType,
            action: "skipped_legal_hold",
            affected: 0,
            message: "Legal hold activo y sin `anonymize` configurado: se conserva sin cambios.",
          });
        }
        continue;
      }

      const { affected } = await resource.erase(subjectId);
      outcomes.push({ resourceType: resource.resourceType, action: "erased", affected });
    } catch (e) {
      outcomes.push({
        resourceType: resource.resourceType,
        action: "error",
        affected: 0,
        message: e instanceof Error ? e.message : String(e),
      });
    }
  }

  const result: ErasureResult = {
    subjectId,
    requestedAt: now.toISOString(),
    outcomes,
  };

  await config.auditSink({
    actorId: opts.actorId ?? subjectId,
    action: "gdpr.erasure",
    occurredAt: result.requestedAt,
    targetId: subjectId,
    metadata: {
      outcomes: outcomes.map((o) => ({ resourceType: o.resourceType, action: o.action, affected: o.affected })),
    },
  }).catch((auditError: unknown) => {
    // eslint-disable-next-line no-console
    console.error("[audit-compliance:erasure] fallo el audit sink", auditError);
  });

  return result;
}
