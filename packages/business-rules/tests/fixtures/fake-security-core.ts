/**
 * NO reimplementa security-core: solo re-exporta sus propios helpers de
 * testing (`@modulos/security-core/testing`) y agrega una conveniencia
 * puntual (`subjectWithPermissions`) para no repetir el armado del array
 * de `permissions` en cada test de business-rules.
 */
export { createFakeSubject, createInMemoryAuditSink, resetPolicyRegistry } from "@modulos/security-core/testing";

import { createFakeSubject } from "@modulos/security-core/testing";
import type { Subject } from "@modulos/security-core";

export function subjectWithPermissions(actions: string[], overrides: Partial<Subject> = {}): Subject {
  return createFakeSubject({ permissions: actions, ...overrides });
}
