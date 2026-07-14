/**
 * Barrel público del núcleo de `@modulos/audit-compliance` — deliberadamente
 * agnóstico de Next.js (no importa "next" en ningún punto de este grafo, ver
 * `tsup.config.ts`). Corre igual de bien en una Server Action, un worker de
 * cola/cron, o un script de un solo uso.
 *
 * El subpath `@modulos/audit-compliance/security` (que SÍ requiere
 * `next`/`server-only`, vía `authedAction()` de `security-core`) vive en un
 * entry separado — importalo únicamente si necesitás exponer alguna de estas
 * operaciones como Server Action autorizada por usuario.
 */
export type { SubjectId, AuditEntry, AuditSink } from "./types.js";

export * from "./consent/types.js";
export * from "./consent/consent-store.js";
export * from "./consent/consent-service.js";

export * from "./retention/types.js";
export * from "./retention/policy-registry.js";
export * from "./retention/evaluate.js";
export * from "./retention/sweep.js";

export * from "./erasure/types.js";
export * from "./erasure/export-service.js";
export * from "./erasure/erasure-service.js";

export * from "./audit/masking.js";
