import type { KpiDataProvider, KpiDataProviderResult, KpiSubject, ResolvedGroup, ScopeResolverDeps } from "../types.js";

export function createFakeKpiSubject(overrides: Partial<KpiSubject> = {}): KpiSubject {
  return {
    id: "00000000-0000-0000-0000-000000000001",
    permissions: [],
    roles: [],
    ...overrides,
  };
}

/** `KpiDataProvider` fake que siempre devuelve el mismo valor — útil para
 * probar `computeKpi()`/el wrapper de Server Action sin ninguna query real. */
export function createFakeDataProvider(result: KpiDataProviderResult): KpiDataProvider<Record<string, unknown>> {
  return async () => result;
}

/** `ScopeResolverDeps` fake respaldada por un mapa en memoria
 * `subjectId -> ResolvedGroup`, para probar `resolveKpiScope()` en scope
 * "team"/"org" sin `@modulos/user-management` real. */
export function createFakeScopeResolverDeps(groups: {
  team?: Record<string, ResolvedGroup>;
  org?: Record<string, ResolvedGroup>;
}): ScopeResolverDeps {
  return {
    resolveTeamGroup: groups.team
      ? async (subject) => {
          const group = groups.team?.[subject.id];
          if (!group) throw new Error(`[dashboard-analytics/testing] sin fake team group para "${subject.id}".`);
          return group;
        }
      : undefined,
    resolveOrgGroup: groups.org
      ? async (subject) => {
          const group = groups.org?.[subject.id];
          if (!group) throw new Error(`[dashboard-analytics/testing] sin fake org group para "${subject.id}".`);
          return group;
        }
      : undefined,
  };
}
