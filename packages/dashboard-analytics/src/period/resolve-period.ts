import type { PeriodPreset, ResolvedPeriod } from "../types.js";
import { DashboardAnalyticsError } from "../errors.js";

/** Default de mercado del monorepo (mismo criterio que `es-AR`/`ARS` en
 * `@modulos/reports-export`, ver su README punto 6) — overrideable siempre
 * vía el parámetro `timeZone`. */
export const DEFAULT_TIME_ZONE = "America/Argentina/Buenos_Aires";

export interface ResolvePeriodOptions {
  timeZone?: string;
  /** Instante "actual" — parámetro (no `new Date()` interno) para que los
   * tests puedan fijarlo, mismo criterio que `ExportOptions.generatedAt` en
   * `@modulos/reports-export`. */
  now?: Date;
  /** Requerido si `preset === "custom"`. `endIso` se trata como EXCLUSIVO,
   * igual que el resto de los presets. */
  customRange?: { startIso: string; endIso: string };
}

/**
 * Resuelve un preset a instantes concretos + la ventana anterior comparable.
 *
 * LIMITACIÓN DOCUMENTADA (ver README §"Decisiones y supuestos"): los cortes
 * de calendario ("hoy", "esta semana", "este mes", etc.) se calculan
 * formateando `now` en `timeZone` para obtener el año/mes/día LOCAL, y ese
 * año/mes/día se interpreta como medianoche UTC (`YYYY-MM-DDT00:00:00.000Z`)
 * — NO se hace una conversión de zona horaria completa (offset real
 * incluido) para no depender de una librería de tz pesada (`luxon`/
 * `date-fns-tz`) en un paquete pensado para ser una dependencia liviana y
 * standalone. Esto es "suficientemente bueno" para pedir/etiquetar un
 * rango; la autoridad real del filtro es el `KpiDataProvider` (la query SQL
 * real), que puede reinterpretar estos límites con total corrección de tz
 * (ej. `at time zone 'America/Argentina/Buenos_Aires'` en Postgres) si lo
 * necesita. No usar estos límites para nada que requiera precisión de
 * segundos en el borde exacto del corte.
 *
 * La ventana "anterior" (para tendencia, ver `compute/comparison.ts`) es
 * SIEMPRE "misma duración en milisegundos, inmediatamente antes de
 * `startIso`" — no "mismo período del mes/año anterior" (que requeriría
 * aritmética de calendario con meses de distinta longitud). Es una
 * simplificación deliberada y documentada, no un olvido: un caller que
 * necesite comparación interanual calendario-exacta debe calcularla aparte
 * y pasar `preset: "custom"` dos veces (período actual + anterior) o
 * extender este paquete.
 */
export function resolvePeriod(preset: PeriodPreset, options: ResolvePeriodOptions = {}): ResolvedPeriod {
  const timeZone = options.timeZone ?? DEFAULT_TIME_ZONE;
  const now = options.now ?? new Date();

  if (preset === "custom") {
    if (!options.customRange) {
      throw new DashboardAnalyticsError(
        "INVALID_PERIOD",
        '[dashboard-analytics] preset "custom" requiere customRange: { startIso, endIso }.'
      );
    }
    const start = new Date(options.customRange.startIso);
    const end = new Date(options.customRange.endIso);
    assertValidRange(start, end);
    return buildResolvedPeriod(preset, start, end, timeZone);
  }

  const { year, month, day } = getLocalDateParts(now, timeZone);
  const end = now;
  let start: Date;

  switch (preset) {
    case "today":
      start = utcMidnight(year, month, day);
      break;
    case "wtd": {
      // Semana ISO: lunes como primer día. `getUTCDay()` sobre una fecha
      // construida a medianoche local devuelve 0=domingo..6=sábado.
      const midnight = utcMidnight(year, month, day);
      const isoDayOfWeek = midnight.getUTCDay() === 0 ? 7 : midnight.getUTCDay();
      start = addDays(midnight, -(isoDayOfWeek - 1));
      break;
    }
    case "mtd":
      start = utcMidnight(year, month, 1);
      break;
    case "qtd": {
      const quarterStartMonth = Math.floor((month - 1) / 3) * 3 + 1;
      start = utcMidnight(year, quarterStartMonth, 1);
      break;
    }
    case "ytd":
      start = utcMidnight(year, 1, 1);
      break;
    case "last_7d":
      start = addDays(utcMidnight(year, month, day), -7);
      break;
    case "last_30d":
      start = addDays(utcMidnight(year, month, day), -30);
      break;
    default: {
      const _exhaustive: never = preset;
      throw new DashboardAnalyticsError("INVALID_PERIOD", `[dashboard-analytics] preset desconocido: ${_exhaustive}`);
    }
  }

  return buildResolvedPeriod(preset, start, end, timeZone);
}

function buildResolvedPeriod(preset: PeriodPreset, start: Date, end: Date, timeZone: string): ResolvedPeriod {
  assertValidRange(start, end);
  const durationMs = end.getTime() - start.getTime();
  const previousEnd = start;
  const previousStart = new Date(start.getTime() - durationMs);

  return {
    preset,
    startIso: start.toISOString(),
    endIso: end.toISOString(),
    previousStartIso: previousStart.toISOString(),
    previousEndIso: previousEnd.toISOString(),
    timeZone,
  };
}

function assertValidRange(start: Date, end: Date): void {
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    throw new DashboardAnalyticsError("INVALID_PERIOD", "[dashboard-analytics] rango de período con fecha inválida.");
  }
  if (start.getTime() >= end.getTime()) {
    throw new DashboardAnalyticsError(
      "INVALID_PERIOD",
      "[dashboard-analytics] el inicio del período debe ser estrictamente anterior al fin."
    );
  }
}

function getLocalDateParts(date: Date, timeZone: string): { year: number; month: number; day: number } {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const parts = formatter.formatToParts(date);
  const get = (type: string): number => Number(parts.find((p) => p.type === type)?.value ?? "0");
  return { year: get("year"), month: get("month"), day: get("day") };
}

function utcMidnight(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}
