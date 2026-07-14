import type { Document, DocumentVersion } from "../types.js";

/**
 * Costura de persistencia de versiones. Nunca expone un método `delete`
 * real: las versiones son inmutables y no se borran físicamente (ver
 * decisión 5 del README) — a lo sumo `status: "deleted"` (soft-delete,
 * ej. tras un rollback que las supera) vía `update()`.
 */
export interface DocumentVersionStore {
  findById(id: string): Promise<DocumentVersion | undefined>;
  /** Ordenado por `versionNumber` descendente (la más nueva primero) —
   * contrato exigido por `rollbackToVersion()`, que asume esto para
   * calcular el próximo `versionNumber`. */
  listByDocument(documentId: string): Promise<DocumentVersion[]>;
  insert(version: Omit<DocumentVersion, "id" | "createdAt">): Promise<DocumentVersion>;
  update(id: string, patch: Partial<DocumentVersion>): Promise<DocumentVersion | undefined>;
}

export interface CreateVersionInput {
  documentId: string;
  storagePath: string;
  mimeType: string;
  sizeBytes: number;
  checksumSha256: string;
  changeNote?: string;
  createdBy: string;
}

export interface DocumentVersionServiceConfig {
  versionStore: DocumentVersionStore;
  /** Debe actualizar `Document.currentVersionId`/`status`/`updatedAt` —
   * inyectado en vez de que este servicio importe `DocumentStore`
   * directamente, para no acoplar el módulo de versionado al de
   * documentos (permite testear cada uno con su propio fake mínimo). */
  setCurrentVersion: (documentId: string, versionId: string) => Promise<Document | undefined>;
}
