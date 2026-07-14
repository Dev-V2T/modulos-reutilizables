/**
 * Subpath opcional (`@modulos/notifications/security`): SOLO importar desde
 * acá si se necesita exponer un envío como Server Action autorizada. A
 * diferencia del entry principal, este módulo arrastra transitivamente
 * "next"/"server-only" (vía `authedAction` de `@modulos/security-core`) — ver
 * `tsup.config.ts` y README §"Decisiones y supuestos".
 */
export { createAuthorizedSendAction, type AuthorizedSendConfig } from "./authorized-send.js";
