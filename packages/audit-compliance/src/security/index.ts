/**
 * Subpath `@modulos/audit-compliance/security` — wrappers opcionales que
 * envuelven `authedAction()`/`can()` REALES de `@modulos/security-core` para
 * exponer consentimiento/exportación/borrado como Server Actions autorizadas
 * por usuario. Importa `next`/`server-only` transitivamente (vía
 * `security-core`); el entry principal (`@modulos/audit-compliance`) NUNCA
 * lo hace — ver `tsup.config.ts`.
 */
export * from "./consent-actions.js";
export * from "./export-actions.js";
export * from "./erasure-actions.js";
