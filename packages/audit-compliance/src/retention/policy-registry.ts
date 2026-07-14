import type { RetentionPolicy } from "./types.js";

// Mismo patrón que el registry de políticas de autorización de
// `@modulos/security-core` (`authz/registry.ts`): un único `Map` a nivel de
// módulo, referenciado SOLO desde el entry principal de este paquete (nunca
// desde `security/index.ts` — ver `tsup.config.ts`), para no repetir el
// hallazgo de singleton duplicado entre dos entry points documentado en
// `@modulos/crud-kit`/`@modulos/notifications`.
const registry = new Map<string, RetentionPolicy>();

/**
 * Registra la política de retención de un `resourceType`. Falla fuerte ante
 * doble-registro, igual que `registerPolicy()` de `security-core`: un
 * registro duplicado accidental es un bug de configuración, no algo a
 * tolerar silenciosamente.
 */
export function registerRetentionPolicy(policy: RetentionPolicy): void {
  if (registry.has(policy.resourceType)) {
    throw new Error(
      `[audit-compliance] Ya existe una política de retención para "${policy.resourceType}". ` +
        "Si es intencional (ej. en tests), llamá primero a __clearRetentionRegistryForTests()."
    );
  }
  registry.set(policy.resourceType, policy);
}

export function getRetentionPolicy(resourceType: string): RetentionPolicy | undefined {
  return registry.get(resourceType);
}

export function hasRetentionPolicy(resourceType: string): boolean {
  return registry.has(resourceType);
}

export function listRetentionPolicies(): RetentionPolicy[] {
  return [...registry.values()];
}

/** Solo para tests: limpia el registry global entre casos. No usar en runtime de app. */
export function __clearRetentionRegistryForTests(): void {
  registry.clear();
}
