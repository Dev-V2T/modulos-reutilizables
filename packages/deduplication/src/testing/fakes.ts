import type { TeamResolver } from "../visibility/types.js";
import type { ContactMergeStore } from "../core/merge.js";
import type { Contact, MergeExecutionResult, MergePlan, TenantId } from "../types.js";
import type { Result } from "../result.js";
import { ok, err } from "../result.js";

/** `TeamResolver` fake para tests: `managed` es un mapa fijo
 * `managerId -> ownerUserId[]`, sin ningún I/O real. Mismo espíritu que
 * `createFakeTeamResolver()` de `@modulos/scheduling/testing`. */
export function createFakeTeamResolver(managed: Record<string, string[]>): TeamResolver {
  return {
    async resolveManagedOwnerIds(subject) {
      return managed[subject.id] ?? [];
    },
  };
}

/**
 * `ContactMergeStore` en memoria — apto solo para tests unitarios de
 * `core/merge.ts` y de las Server Actions de `security/authorized-actions.ts`,
 * NUNCA para producción (sin persistencia real, sin transacción real). A
 * diferencia de un fake ingenuo, esta versión SÍ valida el aislamiento de
 * tenant: `applyMergePlan()` rechaza con `TENANT_MISMATCH` si algún contacto
 * involucrado no pertenece al `tenantId` recibido, para que un test que
 * intente cruzar tenants por error falle de inmediato en vez de
 * silenciarse (ver README, decisión 1).
 */
export interface InMemoryContactMergeStore {
  store: ContactMergeStore;
  contacts: Map<string, Contact>;
  mergesApplied: MergePlan[];
}

export function createInMemoryContactMergeStore(initial: Contact[] = []): InMemoryContactMergeStore {
  const contacts = new Map(initial.map((c) => [c.id, c]));
  const mergesApplied: MergePlan[] = [];

  const store: ContactMergeStore = {
    async applyMergePlan(tenantId: TenantId, plan: MergePlan): Promise<Result<MergeExecutionResult>> {
      const involvedIds = [plan.survivorContactId, ...plan.discardedContactIds];
      for (const id of involvedIds) {
        const contact = contacts.get(id);
        if (contact && contact.tenantId !== tenantId) {
          return err(
            "TENANT_MISMATCH",
            `Contacto "${id}" pertenece al tenant "${contact.tenantId}", no a "${tenantId}".`
          );
        }
      }

      for (const discardedId of plan.discardedContactIds) {
        contacts.delete(discardedId);
      }
      mergesApplied.push(plan);

      return ok({
        survivorContactId: plan.survivorContactId,
        mergedContactIds: plan.discardedContactIds,
        mergedAt: new Date().toISOString(),
      });
    },
  };

  return { store, contacts, mergesApplied };
}

/** Fixture mínimo para construir un `Contact` de test sin repetir todos los
 * campos obligatorios en cada caso. */
export function buildTestContact(overrides: Partial<Contact> & Pick<Contact, "id" | "tenantId">): Contact {
  const now = new Date().toISOString();
  return {
    ownerUserId: "owner-1",
    fullName: "Contacto de prueba",
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}
