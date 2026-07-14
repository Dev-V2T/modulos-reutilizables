import type { Subject } from "../authz/types.js";
import type { AuditEntry, AuditSink } from "../audit/types.js";
import { __clearPolicyRegistryForTests } from "../authz/registry.js";

export function createFakeSubject(overrides: Partial<Subject> = {}): Subject {
  return {
    id: "00000000-0000-0000-0000-000000000001",
    email: "test@example.com",
    permissions: [],
    roles: [],
    aal: "aal1",
    aalAuthenticatedAt: null,
    ...overrides,
  };
}

export interface InMemoryAuditSink {
  sink: AuditSink;
  entries: AuditEntry[];
}

export function createInMemoryAuditSink(): InMemoryAuditSink {
  const entries: AuditEntry[] = [];
  const sink: AuditSink = async (entry) => {
    entries.push(entry);
  };
  return { sink, entries };
}

/** Limpia el registry global de políticas entre tests. Envuelve el helper
 * interno de authz/registry.ts para que los tests de consumidores no
 * necesiten importar directamente de un módulo "interno". */
export function resetPolicyRegistry(): void {
  __clearPolicyRegistryForTests();
}
