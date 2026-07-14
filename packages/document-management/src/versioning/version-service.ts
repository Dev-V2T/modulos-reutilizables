import type { DocumentVersion } from "../types.js";
import type { Result } from "../result.js";
import type { CreateVersionInput, DocumentVersionServiceConfig } from "./types.js";

/**
 * Pura, implementada: compara el checksum de un candidato contra la
 * versión vigente. Extraída para poder testearla sin ningún store, y
 * reusada por `addVersion()` — ver decisión 4 del README (versionado
 * inmutable, sin duplicados por reintento).
 */
export function isDuplicateOfCurrent(
  candidateChecksumSha256: string,
  currentVersion: Pick<DocumentVersion, "checksumSha256"> | undefined
): boolean {
  if (!currentVersion) return false;
  return currentVersion.checksumSha256 === candidateChecksumSha256;
}

export interface DocumentVersionService {
  /**
   * STUB — diseño fijado. Debe: (1) traer la versión ACTUAL del documento
   * (`versionStore.listByDocument()[0]`, dado el contrato de orden
   * descendente del store), (2) si `isDuplicateOfCurrent()` da `true` para
   * el checksum del input, devolver `err("CONFLICT", ...)` sin crear
   * nada, (3) insertar la versión nueva con `versionNumber = actual + 1`
   * (o `1` si no hay ninguna) y `status: "active"`, (4) marcar la versión
   * anterior (si existía) como `status: "superseded"` — NUNCA "deleted":
   * sigue siendo recuperable vía historial/rollback, (5) llamar a
   * `config.setCurrentVersion(documentId, nuevaVersion.id)`, (6) devolver
   * `ok(nuevaVersion)`.
   */
  addVersion(input: CreateVersionInput): Promise<Result<DocumentVersion>>;

  /**
   * STUB — diseño fijado. Historial completo, más nueva primero (delega
   * directo en `versionStore.listByDocument()` — no hay lógica de negocio
   * propia que agregar acá; se deja como stub en vez de implementarse
   * trivialmente para mantener el contrato de la interfaz explícito y dar
   * un punto de extensión futuro, ej. paginado).
   */
  listHistory(documentId: string): Promise<DocumentVersion[]>;

  /**
   * STUB — diseño fijado. "Rollback" NUNCA reescribe ni reordena versiones
   * existentes (violaría inmutabilidad) — en cambio, crea una versión
   * NUEVA cuyo contenido (`storagePath`/`checksumSha256`/`mimeType`/
   * `sizeBytes`) es una copia de `targetVersionId`, con
   * `changeNote: "Rollback a v{N}"` autogenerado si no se provee uno. Debe
   * reusar `addVersion()` internamente (mismo camino de
   * detección-de-duplicado y actualización de puntero) en vez de duplicar
   * su lógica.
   */
  rollbackToVersion(
    documentId: string,
    targetVersionId: string,
    actorId: string
  ): Promise<Result<DocumentVersion>>;
}

export function createDocumentVersionService(
  _config: DocumentVersionServiceConfig
): DocumentVersionService {
  throw new Error(
    "createDocumentVersionService() no implementado — ver comentarios de diseño en cada método de la interfaz DocumentVersionService."
  );
}
