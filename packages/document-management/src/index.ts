/**
 * Barrel público del núcleo — deliberadamente agnóstico de Next.js (ver
 * README §"Decisiones y supuestos"). No reexporta `./access`, `./alerts`,
 * `./versioning`, `./storage` ni `./security`: cada uno es un subpath
 * propio (`@modulos/document-management/access`, etc.), para tree-shaking
 * y para que cada uno declare con precisión qué arrastra (mismo criterio
 * que `@modulos/scheduling`).
 */

export * from "./types.js";
export * from "./result.js";

export { computeDocumentExpirationStatus, DEFAULT_EXPIRING_SOON_WINDOW_DAYS } from "./core/expiration.js";
export { createDocumentService } from "./core/document-service.js";
export type {
  DocumentService,
  DocumentServiceConfig,
  DocumentStore,
  CreateDocumentInput,
} from "./core/document-service.js";
