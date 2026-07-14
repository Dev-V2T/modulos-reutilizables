import type { TrendDirection } from "../types.js";

export interface KpiComparison {
  deltaAbs: number | null;
  deltaPct: number | null;
  trend: TrendDirection;
}

/**
 * Calcula la variación entre el valor actual y el del período anterior.
 * Pura, sin dependencias.
 *
 * Decisiones (ver README §"Decisiones y supuestos"):
 *   - `previousValue == null` (sin histórico comparable, ej. KPI nuevo) ->
 *     `{ deltaAbs: null, deltaPct: null, trend: "flat" }`. `"flat"` se eligió
 *     sobre `"up"` porque no hay evidencia de una tendencia real, y sobre
 *     un cuarto valor tipo `"unknown"` porque agregar un cuarto estado a
 *     `TrendDirection` obligaría a toda la UI consumidora a manejar un caso
 *     extra solo para esta situación poco frecuente; `deltaPct: null` ya es
 *     la señal explícita de "sin comparación disponible" que la UI debe
 *     chequear antes de renderizar un badge de variación.
 *   - `previousValue === 0` y `value !== 0`: `deltaPct` es matemáticamente
 *     indefinido (división por cero) -> se devuelve `null`, NUNCA
 *     `Infinity`/`NaN` (ninguno de los dos serializa de forma útil en JSON
 *     ni tiene una representación de UI razonable).
 *   - `previousValue === 0` y `value === 0`: `deltaPct: 0`, `trend: "flat"`.
 */
export function calcKpiComparison(value: number, previousValue: number | null | undefined): KpiComparison {
  if (previousValue === null || previousValue === undefined) {
    return { deltaAbs: null, deltaPct: null, trend: "flat" };
  }

  const deltaAbs = value - previousValue;
  const deltaPct = previousValue === 0 ? (value === 0 ? 0 : null) : (deltaAbs / Math.abs(previousValue)) * 100;
  const trend: TrendDirection = deltaAbs > 0 ? "up" : deltaAbs < 0 ? "down" : "flat";

  return { deltaAbs, deltaPct, trend };
}
