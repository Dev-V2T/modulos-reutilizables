/**
 * Barrel núcleo de `@modulos/deduplication` — deliberadamente agnóstico de
 * Next.js (no importa "next" en ningún punto de este grafo). Ver
 * `@modulos/deduplication/visibility` y `@modulos/deduplication/security`
 * para las piezas que sí lo requieren.
 */
export * from "./types.js";
export * from "./result.js";
export * from "./core/tenant-guard.js";
export * from "./core/normalization.js";
export * from "./core/similarity.js";
export * from "./core/blocking.js";
export * from "./core/matching.js";
export * from "./core/merge.js";
