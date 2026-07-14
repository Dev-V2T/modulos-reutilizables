import type { Document, DocumentAclEntry, DocumentVersion, RenewalAlert } from "../types.js";
import type { DocumentStore } from "../core/document-service.js";
import type { DocumentVersionStore } from "../versioning/types.js";
import type { DocumentAclStore, TeamMembershipResolver } from "../access/types.js";
import type { AlertDispatcher, AlertStore } from "../alerts/types.js";
import { ok, type Result } from "../result.js";

/**
 * `TeamMembershipResolver` fake para tests: `members` es un mapa fijo
 * `teamId -> userId[]` provisto por el test, sin I/O real — mismo espíritu
 * que `createFakeTeamResolver()` en `@modulos/scheduling/src/testing/fakes.ts`.
 */
export function createFakeTeamMembershipResolver(
  members: Record<string, string[]>
): TeamMembershipResolver {
  return {
    async isMember(userId, teamId) {
      return (members[teamId] ?? []).includes(userId);
    },
  };
}

/**
 * `DocumentAclStore` en memoria — apto solo para tests unitarios de
 * `access/policy.ts` y de la composición en `security/authorized-actions.ts`,
 * NUNCA para producción (sin persistencia real, no aplica RLS). Ver
 * README, "Limitaciones conocidas".
 */
export function createInMemoryAclStore(initial: DocumentAclEntry[] = []): DocumentAclStore {
  const entries = [...initial];
  let nextId = entries.length + 1;
  return {
    async listEntriesForDocument(documentId) {
      return entries.filter((e) => e.documentId === documentId);
    },
    async grant(entry) {
      const created: DocumentAclEntry = {
        ...entry,
        id: `acl-${nextId++}`,
        grantedAt: new Date().toISOString(),
      };
      entries.push(created);
      return created;
    },
    async revoke(entryId) {
      const idx = entries.findIndex((e) => e.id === entryId);
      if (idx !== -1) entries.splice(idx, 1);
    },
  };
}

/** `DocumentStore` en memoria — mismo criterio de "solo tests" que el de arriba. */
export function createInMemoryDocumentStore(initial: Document[] = []): DocumentStore {
  const documents = [...initial];
  return {
    async findById(id) {
      return documents.find((d) => d.id === id);
    },
    async insert(doc) {
      const created: Document = {
        ...doc,
        id: `doc-${documents.length + 1}`,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      documents.push(created);
      return created;
    },
    async update(id, patch) {
      const doc = documents.find((d) => d.id === id);
      if (!doc) return undefined;
      Object.assign(doc, patch, { updatedAt: new Date().toISOString() });
      return doc;
    },
    async listExpiringBetween(from, to) {
      return documents.filter((d) => {
        if (!d.expiresAt) return false;
        const t = new Date(d.expiresAt).getTime();
        return t >= from.getTime() && t <= to.getTime();
      });
    },
  };
}

/** `DocumentVersionStore` en memoria — mismo criterio de "solo tests". */
export function createInMemoryVersionStore(initial: DocumentVersion[] = []): DocumentVersionStore {
  const versions = [...initial];
  return {
    async findById(id) {
      return versions.find((v) => v.id === id);
    },
    async listByDocument(documentId) {
      return versions
        .filter((v) => v.documentId === documentId)
        .sort((a, b) => b.versionNumber - a.versionNumber);
    },
    async insert(version) {
      const created: DocumentVersion = {
        ...version,
        id: `ver-${versions.length + 1}`,
        createdAt: new Date().toISOString(),
      };
      versions.push(created);
      return created;
    },
    async update(id, patch) {
      const version = versions.find((v) => v.id === id);
      if (!version) return undefined;
      Object.assign(version, patch);
      return version;
    },
  };
}

/** `AlertDispatcher` fake: registra cada `dispatch()` en memoria en vez de
 * llamar a un proveedor real (`@modulos/notifications` u otro). */
export interface InMemoryAlertDispatcher {
  dispatcher: AlertDispatcher;
  dispatched: Array<{ alert: RenewalAlert; document: Document }>;
}

export function createInMemoryAlertDispatcher(): InMemoryAlertDispatcher {
  const dispatched: Array<{ alert: RenewalAlert; document: Document }> = [];
  const dispatcher: AlertDispatcher = {
    async dispatch(alert, document): Promise<Result<void>> {
      dispatched.push({ alert, document });
      return ok(undefined);
    },
  };
  return { dispatcher, dispatched };
}

/**
 * `AlertStore` en memoria — apto solo para tests de `alert-scheduler.ts`,
 * NUNCA para producción (sin `SELECT ... FOR UPDATE SKIP LOCKED`, no
 * sobrevive un restart). Ver README, "Limitaciones conocidas".
 */
export function createInMemoryAlertStore(initial: RenewalAlert[] = []): AlertStore {
  const alerts = [...initial];
  return {
    async listDue(now) {
      return alerts.filter((a) => a.status === "pending" && new Date(a.sendAt) <= now);
    },
    async markSent(id) {
      const a = alerts.find((x) => x.id === id);
      if (a) a.status = "sent";
    },
    async markFailed(id) {
      const a = alerts.find((x) => x.id === id);
      if (a) a.status = "failed";
    },
    async cancelForDocument(documentId) {
      for (const a of alerts) {
        if (a.documentId === documentId && a.status === "pending") a.status = "cancelled";
      }
    },
  };
}
