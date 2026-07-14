import { AppError } from "@modulos/security-core";
import type { SortPreset } from "../types.js";

/**
 * Resuelve la key de orden que envió el cliente (o `defaultSort` si no
 * envió ninguna) a un `SortPreset` concreto definido por el MÓDULO. El
 * cliente nunca puede enviar un nombre de columna: solo elige entre las
 * keys de `sortPresets`, que ya vienen validadas por el schema Zod
 * (`z.enum`) antes de llegar acá — esta función es la segunda capa
 * (defensa en profundidad) que además traduce a la columna/dirección real.
 */
export function resolveSortPreset(
  sortPresets: Record<string, SortPreset>,
  key: string | undefined,
  defaultSort: string
): SortPreset {
  const resolvedKey = key ?? defaultSort;
  const preset = sortPresets[resolvedKey];
  if (!preset) {
    throw new AppError("VALIDATION_ERROR", "Preset de orden inválido.", {
      sort: [`"${resolvedKey}" no es un preset de orden válido para este recurso.`],
    });
  }
  return preset;
}

/**
 * Valida la configuración de `sortPresets`/`defaultSort` en construcción
 * del recurso (falla rápido: error de configuración, no de request).
 */
export function assertValidSortConfig(
  sortPresets: Record<string, SortPreset>,
  defaultSort: string,
  resourceName: string
): void {
  const keys = Object.keys(sortPresets);
  if (keys.length === 0) {
    throw new Error(`[crud-kit] "${resourceName}": \`sortPresets\` no puede estar vacío.`);
  }
  if (!sortPresets[defaultSort]) {
    throw new Error(
      `[crud-kit] "${resourceName}": \`defaultSort\` ("${defaultSort}") no está presente en \`sortPresets\`.`
    );
  }
  for (const [key, preset] of Object.entries(sortPresets)) {
    if (!preset.column || preset.column.trim() === "") {
      throw new Error(`[crud-kit] "${resourceName}": el preset "${key}" no define \`column\`.`);
    }
    if (!preset.cursorKey || preset.cursorKey.length !== 2) {
      throw new Error(
        `[crud-kit] "${resourceName}": el preset "${key}" debe definir \`cursorKey\` con exactamente 2 columnas.`
      );
    }
  }
}
