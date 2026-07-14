import type { AuditSink } from "@modulos/security-core/audit";
import { evaluateRetention } from "./evaluate.js";
import { getRetentionPolicy } from "./policy-registry.js";
import type { RetentionPolicy, RetentionRecordRef } from "./types.js";

export interface RetentionSweepDeps {
  /**
   * Trae los candidatos a evaluar para esta política. Deliberadamente
   * responsabilidad de la app consumidora (no de este paquete): es quien
   * conoce el storage real y puede pre-filtrar groseramente por fecha en la
   * propia query (ej. `WHERE created_at < now() - interval '...'`) antes de
   * traer filas a memoria — este paquete solo re-verifica la regla exacta
   * (incluido `legalHold`) sobre lo que reciba, nunca confía ciegamente en
   * que el pre-filtro del caller ya excluyó todo lo que no corresponde.
   */
  fetchDueCandidates: (policy: RetentionPolicy) => Promise<RetentionRecordRef[]>;
  /** Ejecuta la expiración de UN registro (`delete` o `anonymize`, según
   * `policy.onExpire`) — el cómo es enteramente responsabilidad de la app
   * consumidora (DELETE de Postgres, llamada a una RPC, etc.). */
  applyExpiration: (record: RetentionRecordRef, policy: RetentionPolicy) => Promise<void>;
  auditSink: AuditSink;
  now?: () => Date;
}

export interface RetentionSweepResult {
  resourceType: string;
  evaluated: number;
  purged: number;
  kept: number;
  errors: { recordId: string; message: string }[];
}

/**
 * Ejecuta un barrido de retención para `resourceType`: trae candidatos,
 * evalúa (`evaluateRetention`, lógica pura) y aplica la expiración de cada
 * registro vencido, uno por uno. Pensada para invocarse desde un cron/job
 * programado de la app consumidora (ver README §"Investigación previa": la
 * práctica recomendada 2025-2026 es un job programado, no un barrido
 * on-demand) — este paquete no incluye scheduler propio.
 *
 * Un error al expirar UN registro puntual no aborta el resto del barrido
 * (se seguiría intentando el siguiente); se acumula en `errors` para que el
 * caller decida cómo reaccionar (reintentar, alertar). El resumen completo
 * del barrido se audita una sola vez al final, exitoso o no.
 */
export async function runRetentionSweep(resourceType: string, deps: RetentionSweepDeps): Promise<RetentionSweepResult> {
  const policy = getRetentionPolicy(resourceType);
  if (!policy) {
    throw new Error(`[audit-compliance] No hay política de retención registrada para "${resourceType}".`);
  }

  const now = (deps.now ?? (() => new Date()))();
  const candidates = await deps.fetchDueCandidates(policy);
  const { due, kept } = evaluateRetention(candidates, policy, now);

  const errors: RetentionSweepResult["errors"] = [];
  let purged = 0;

  for (const record of due) {
    try {
      await deps.applyExpiration(record, policy);
      purged += 1;
    } catch (e) {
      errors.push({ recordId: record.id, message: e instanceof Error ? e.message : String(e) });
    }
  }

  const result: RetentionSweepResult = {
    resourceType,
    evaluated: candidates.length,
    purged,
    kept: kept.length,
    errors,
  };

  // Auditoría del RESUMEN del barrido (no una entrada por registro purgado
  // — evitaría inundar el audit log en un barrido de miles de filas). Se
  // espera (`await`) en vez de fire-and-forget: un sweep corre en un
  // cron/worker sin límite de latencia de request-response, así que se
  // prioriza no perder la entrada de auditoría por un proceso que termina
  // apenas después (mismo criterio que el núcleo de `notifications`, no el
  // de `authedAction()` — ver README).
  await deps
    .auditSink({
      actorId: "system",
      action: "retention.sweep",
      occurredAt: now.toISOString(),
      metadata: {
        resourceType,
        onExpire: policy.onExpire,
        evaluated: result.evaluated,
        purged: result.purged,
        kept: result.kept,
        errorCount: errors.length,
      },
    })
    .catch((auditError: unknown) => {
      // eslint-disable-next-line no-console
      console.error("[audit-compliance:retention] fallo el audit sink", auditError);
    });

  return result;
}
