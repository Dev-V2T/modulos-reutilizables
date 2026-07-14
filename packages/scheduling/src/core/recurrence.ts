import type { RecurrenceRule, TimeRange } from "../types.js";

/**
 * STUB — diseño fijado, implementación pendiente.
 *
 * Debe expandir una `RecurrenceRule` (string RFC 5545) a una lista concreta
 * de `TimeRange` dentro de `window`, usando la librería `rrule` (dependencia
 * ya declarada en package.json — ver README §"Recurrencia" sobre por qué no
 * se reimplementa RFC 5545 a mano):
 *
 * 1. Parsear `rule.rrule` con `rrulestr()` de la librería `rrule`.
 * 2. Llamar a `.between(window.startsAt, window.endsAt, true)` para obtener
 *    las fechas de inicio de cada ocurrencia dentro de la ventana.
 * 3. Para cada fecha, calcular `endsAt` sumando la MISMA duración que el
 *    turno base (`endsAt - startsAt` del `Appointment` original — por eso
 *    esta función necesita recibir esa duración, no solo la regla).
 * 4. Excluir cualquier fecha presente en `rule.exceptionDates` (comparación
 *    exacta tras normalizar a UTC).
 * 5. NO persistir nada acá: esta función es pura (regla + ventana -> rangos).
 *    Materializar el resultado en `appointment_instances` es responsabilidad
 *    de la capa de servicio (`appointment-service.ts`), que decide la
 *    ventana rodante (ver README, ej. próximos 90 días) y qué instancias ya
 *    existen como override para no pisarlas.
 */
export function expandRecurrence(
  _rule: RecurrenceRule,
  _occurrenceDurationMs: number,
  _window: TimeRange
): TimeRange[] {
  throw new Error(
    "expandRecurrence() no implementado — ver comentario de diseño en core/recurrence.ts"
  );
}
