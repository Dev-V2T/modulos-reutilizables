/**
 * Barrel público de `@modulos/user-management`. Re-exporta todo lo estable
 * de cada submódulo — no hay subpath exports separados (a diferencia de
 * `security-core`/`notifications`) porque, a diferencia de esos paquetes,
 * TODO acá arrastra `server-only` transitivamente vía `authedAction()`: no
 * existe una porción "agnóstica de Next" que valga la pena aislar en un
 * entry point propio (ver README §"Decisiones y supuestos").
 */
export * from "./types.js";
export * from "./roles.js";
export * from "./actions-catalog.js";
export * from "./errors.js";
export * from "./hierarchy/index.js";
export * from "./membership/index.js";
export * from "./teams/index.js";
export * from "./organizations/index.js";
export * from "./invitations/index.js";
export * from "./policies/index.js";
