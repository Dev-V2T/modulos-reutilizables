import type { Appointment, ConflictCheckOptions, TimeRange } from "../types.js";

/**
 * Lógica pura, SÍ implementada completa (no es un stub): es la única pieza
 * de este paquete lo bastante chica y autocontenida como para implementarse
 * sin riesgo dentro de un esqueleto de diseño. Ver README, "Decisiones y
 * supuestos", sobre por qué el resto del paquete queda en stubs.
 *
 * IMPORTANTE: esto es un gate de UX (feedback inmediato en el cliente/server
 * action, antes de tocar la base), NO el límite real anti-doble-reserva. Ese
 * límite es el `EXCLUDE USING gist` de `sql/schema.sql` — mismo principio que
 * documenta `@modulos/crud-kit` sobre RLS: un chequeo en TypeScript siempre
 * tiene una ventana de carrera (TOCTOU) entre leer y escribir; la garantía
 * real vive en la base de datos.
 */
export function overlaps(a: TimeRange, b: TimeRange, bufferMinutes = 0): boolean {
  const aStart = new Date(a.startsAt).getTime();
  const aEnd = new Date(a.endsAt).getTime();
  const bStart = new Date(b.startsAt).getTime();
  const bEnd = new Date(b.endsAt).getTime();
  const bufferMs = bufferMinutes * 60_000;

  return aStart < bEnd + bufferMs && bStart < aEnd + bufferMs;
}

/**
 * Devuelve los turnos existentes que solapan con `candidate`, considerando
 * solo aquellos que comparten al menos un `resourceId` o el mismo `ownerId`
 * (dos turnos de dueños/recursos distintos nunca "compiten" por el mismo
 * horario). Pura composición de `overlaps()` — sin I/O: quien la llama es
 * responsable de traer `existing` ya filtrado por rango de fechas razonable
 * (ej. +/- 1 día) para no iterar la tabla entera en memoria.
 */
export function findConflicts(
  candidate: TimeRange & { ownerId: string; resourceIds?: string[] },
  existing: Appointment[],
  opts: ConflictCheckOptions = {}
): Appointment[] {
  const bufferMinutes = opts.bufferMinutes ?? 0;
  const candidateResources = new Set(candidate.resourceIds ?? []);

  return existing.filter((appt) => {
    const sharesOwner = appt.ownerId === candidate.ownerId;
    const sharesResource = (appt.resourceIds ?? []).some((r) => candidateResources.has(r));
    if (!sharesOwner && !sharesResource) return false;
    return overlaps(candidate, appt, bufferMinutes);
  });
}
