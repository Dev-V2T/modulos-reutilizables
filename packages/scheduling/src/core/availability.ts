import type { Appointment, AvailabilityWindow, TimeRange } from "../types.js";

export interface ComputeAvailableSlotsInput {
  /** Ventana total dentro de la que se buscan huecos (ej. horario laboral de hoy). */
  window: TimeRange;
  /** Turnos ya ocupados dentro de `window` (traídos por quien llama, ya
   * filtrados por `ownerId`/`resourceId` — esta función no hace I/O). */
  busy: Appointment[];
  /** Duración deseada del hueco a encontrar, en minutos. */
  durationMinutes: number;
  /** Colchón mínimo entre turnos consecutivos, en minutos. Default: 0. */
  bufferMinutes?: number;
}

/**
 * STUB — diseño fijado, implementación pendiente.
 *
 * Debe devolver la lista de `AvailabilityWindow` libres de al menos
 * `durationMinutes` dentro de `input.window`, dado el conjunto de turnos ya
 * ocupados (`input.busy`). Algoritmo previsto (barrido de línea clásico):
 *
 * 1. Ordenar `busy` por `startsAt` ascendente.
 * 2. Recorrer con un cursor que arranca en `window.startsAt`; por cada turno
 *    ocupado, si `cursor + durationMinutes + bufferMinutes <= turno.startsAt`,
 *    emitir un hueco `[cursor, turno.startsAt - bufferMinutes]`; avanzar
 *    `cursor` a `max(cursor, turno.endsAt + bufferMinutes)`.
 * 3. Al final, si queda espacio entre el último `cursor` y `window.endsAt`,
 *    emitir un último hueco.
 * 4. Descartar huecos menores a `durationMinutes` (no tiene sentido
 *    devolver un hueco donde no entra ningún turno del tamaño pedido).
 *
 * Nota de diseño: recibe `busy` ya resuelto (no un `ownerId` + cliente de
 * datos) para mantener este módulo puro y testeable sin Supabase — mismo
 * criterio que `findConflicts()` en `conflict-detection.ts`.
 */
export function computeAvailableSlots(_input: ComputeAvailableSlotsInput): AvailabilityWindow[] {
  throw new Error(
    "computeAvailableSlots() no implementado — ver comentario de diseño en core/availability.ts"
  );
}
