/**
 * Barrel público del núcleo de `@modulos/dashboard-analytics`. Agnóstico de
 * Next.js y de `@supabase/supabase-js` — ver README y `tsup.config.ts`.
 * Los subpaths `/security` (Server Action autorizada con
 * `@modulos/security-core`) y `/realtime` (suscripción a refrescos vía
 * Supabase Realtime) se importan aparte a propósito.
 */
export * from "./types.js";
export * from "./errors.js";
export * from "./registry/index.js";
export * from "./scope/index.js";
export * from "./period/index.js";
export * from "./compute/index.js";
export * from "./cache/index.js";
export * from "./request/index.js";
