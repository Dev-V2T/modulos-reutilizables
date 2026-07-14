import type { TemplateDefinition } from "./types.js";

/**
 * Registry singleton de plantillas, mismo patrón que `authz/registry.ts` de
 * `@modulos/security-core`: falla fuerte ante doble-registro (bug de
 * configuración, no algo a tolerar en silencio) y expone un reset explícito
 * para tests. Vive ÚNICAMENTE en el entry `index.ts` (nunca en
 * `security/index.ts`) — ver `tsup.config.ts` para por qué eso importa.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const registry = new Map<string, TemplateDefinition<any>>();

export function registerTemplate<TData>(def: TemplateDefinition<TData>): void {
  if (!def.id || def.id.trim() === "") {
    throw new Error("[notifications] El id de una plantilla no puede estar vacío.");
  }
  if (registry.has(def.id)) {
    throw new Error(
      `[notifications] Ya existe una plantilla registrada con id "${def.id}". ` +
        "Si es intencional (ej. en tests), llamá primero a resetTemplateRegistry()."
    );
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  registry.set(def.id, def as TemplateDefinition<any>);
}

export function getTemplate(id: string): TemplateDefinition<unknown> | undefined {
  return registry.get(id);
}

export function listTemplateIds(): string[] {
  return Array.from(registry.keys());
}

/** Solo para tests: limpia el registry global entre casos. No usar en runtime de app. */
export function resetTemplateRegistry(): void {
  registry.clear();
}
