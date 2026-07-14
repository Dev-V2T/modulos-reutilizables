import type { RetentionEvaluation, RetentionPolicy, RetentionRecordRef } from "./types.js";

/**
 * Lógica pura (sin I/O) de evaluación de retención: dada una lista de
 * candidatos y una política, decide cuáles están vencidos (`due`) y cuáles
 * se conservan, con el motivo (`kept`). Separada deliberadamente de
 * `sweep.ts` (que sí hace I/O vía callbacks) para que sea 100% testeable sin
 * mocks — ver README §"Decisiones y supuestos".
 *
 * Reglas, en orden de prioridad:
 * 1. `legalHold: true` → SIEMPRE se conserva, sin importar la antigüedad.
 * 2. `referenceDate` inválida/no parseable → se conserva por seguridad
 *    (nunca se borra un registro cuya antigüedad no se pudo determinar con
 *    certeza — fail-safe, no fail-open).
 * 3. En cualquier otro caso, vencido si `now - referenceDate >= retentionMs`.
 */
export function evaluateRetention(
  records: readonly RetentionRecordRef[],
  policy: RetentionPolicy,
  now: Date = new Date()
): RetentionEvaluation {
  const due: RetentionRecordRef[] = [];
  const kept: RetentionEvaluation["kept"] = [];

  for (const record of records) {
    if (record.legalHold) {
      kept.push({ record, reason: "legal_hold" });
      continue;
    }

    const referenceTime = Date.parse(record.referenceDate);
    if (Number.isNaN(referenceTime)) {
      kept.push({ record, reason: "invalid_reference_date" });
      continue;
    }

    const ageMs = now.getTime() - referenceTime;
    if (ageMs >= policy.retentionMs) {
      due.push(record);
    } else {
      kept.push({ record, reason: "not_due" });
    }
  }

  return { due, kept };
}
