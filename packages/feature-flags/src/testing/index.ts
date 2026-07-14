/**
 * Barrel del subpath `@modulos/feature-flags/testing`. Separado del barrel
 * raíz a propósito (mismo criterio que `@modulos/security-core/testing`):
 * para que un fake de test nunca termine arrastrado por accidente en un
 * import de producción del paquete raíz.
 */

export { createInMemoryFlagStore } from "./fakes.js";
