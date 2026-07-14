/**
 * NO reimplementa security-core: solo re-exporta sus propios helpers de
 * testing (`@modulos/security-core/testing`) y agrega una conveniencia
 * puntual (`subjectWithPermissions`) para no repetir el armado de
 * `"<resource>:<verbo>"` en cada test de crud-kit.
 */
export {
  createFakeSubject,
  createInMemoryAuditSink,
  resetPolicyRegistry,
} from "@modulos/security-core/testing";

import { createFakeSubject } from "@modulos/security-core/testing";
import type { Subject } from "@modulos/security-core";

export function subjectWithPermissions(
  resource: string,
  verbs: Array<"create" | "read" | "update" | "delete">,
  overrides: Partial<Subject> = {}
): Subject {
  return createFakeSubject({
    permissions: verbs.map((verb) => `${resource}:${verb}`),
    ...overrides,
  });
}
