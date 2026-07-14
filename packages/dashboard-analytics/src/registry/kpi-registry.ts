import type { KpiDefinition, KpiSubject } from "../types.js";
import { DashboardAnalyticsError } from "../errors.js";

/**
 * Registro de `KpiDefinition`s. Deliberadamente una CLASE instanciable, no un
 * singleton de módulo (a diferencia de `authz/registry.ts` de
 * `security-core`) — ver README §"Decisiones y supuestos", punto 3: un
 * mismo proceso puede necesitar más de un registry (tests en paralelo,
 * multi-tenant con catálogos de KPIs distintos por línea de negocio) sin
 * pisarse por un estado global mutable compartido. La app consumidora
 * normalmente instancia UNA `KpiRegistry` al boot y la reutiliza (ej.
 * exportada desde un módulo `dashboard/registry.ts` propio).
 */
export class KpiRegistry {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private readonly definitions = new Map<string, KpiDefinition<any>>();

  /**
   * Registra una definición. Lanza si:
   *   - `id` ya está registrado y no se pasó `allowOverride: true` (evita
   *     que un import duplicado o un typo pise silenciosamente una
   *     definición existente).
   *   - `unit === "currency"` sin `currency` (ISO 4217) provisto.
   *   - `scopePermissions` está vacío (un KPI sin ningún nivel de scope
   *     permitido no es visible para nadie nunca — probable error de
   *     configuración, se rechaza temprano en vez de fallar en runtime al
   *     primer request).
   */
  register<TFilters>(def: KpiDefinition<TFilters>, options: { allowOverride?: boolean } = {}): void {
    if (this.definitions.has(def.id) && !options.allowOverride) {
      throw new DashboardAnalyticsError(
        "INVALID_KPI_DEFINITION",
        `[dashboard-analytics] ya existe un KPI registrado con id "${def.id}". ` +
          `Pasá { allowOverride: true } si es intencional (ej. hot-reload en dev/tests).`
      );
    }
    if (def.unit === "currency" && !def.currency) {
      throw new DashboardAnalyticsError(
        "INVALID_KPI_DEFINITION",
        `[dashboard-analytics] KPI "${def.id}" tiene unit "currency" pero no define "currency" (ISO 4217).`
      );
    }
    if (Object.keys(def.scopePermissions).length === 0) {
      throw new DashboardAnalyticsError(
        "INVALID_KPI_DEFINITION",
        `[dashboard-analytics] KPI "${def.id}" no define ningún scopePermissions — sería invisible ` +
          `para cualquier subject. Definí al menos { own: "<permiso>" }.`
      );
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    this.definitions.set(def.id, def as KpiDefinition<any>);
  }

  get(id: string): KpiDefinition<unknown> | undefined {
    return this.definitions.get(id);
  }

  /** Todas las definiciones para las que `subject` tiene AL MENOS UN nivel
   * de scope permitido (independientemente de cuál termine resolviéndose en
   * una request puntual) — pensado para poblar "qué KPIs puede agregar este
   * subject a su dashboard", no para autorizar una lectura concreta (eso lo
   * hace `resolveKpiScope()`). */
  listForSubject(subject: KpiSubject): KpiDefinition<unknown>[] {
    return [...this.definitions.values()].filter((def) =>
      Object.values(def.scopePermissions).some(
        (permission) => permission !== undefined && subject.permissions.includes(permission)
      )
    );
  }

  /** Solo para tests: vacía el registry sin afectar otras instancias. */
  clear(): void {
    this.definitions.clear();
  }
}
