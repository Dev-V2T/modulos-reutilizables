/**
 * Catálogo de `ActionRef` (strings de `@modulos/security-core`) que este
 * paquete usa en sus `authedAction()`. Centralizarlos acá evita el typo
 * clásico "el string que registra la `PolicyFn` no es exactamente el mismo
 * que el que usa la Server Action" — ambos lados deben importar de acá.
 * Mismo formato plano `"<entidad>.<verbo>"` que el resto del monorepo (ej.
 * `USER_MANAGEMENT_ACTIONS` de `@modulos/user-management`).
 *
 * Tres acciones DISTINTAS a propósito, no una sola "data.import" genérica —
 * ver README §"Quién tiene permiso de importar": el diseño asume que
 * validar (dry-run, no muta nada) y confirmar (escribe) son privilegios
 * separables, y que la app consumidora debe poder otorgar el primero a un
 * público más amplio que el segundo.
 */
export const IMPORT_EXPORT_ACTIONS = {
  /** Dry-run: parsea y valida, nunca escribe. Rol recomendado: cualquiera
   * habilitado a "intentar" un import (ej. el mismo rol que puede crear
   * los registros individualmente). */
  IMPORT_VALIDATE: "data.import.validate",
  /** Escribe las filas válidas. Rol recomendado: un rol elevado (ej.
   * admin/data-manager), con `requireMfa` en `true` — ver README. */
  IMPORT_COMMIT: "data.import.commit",
  /** Genera un archivo de export a partir de filas ya autorizadas/filtradas
   * por el caller (mismo contrato que `@modulos/reports-export`). */
  EXPORT_EXECUTE: "data.export.execute",
} as const;

export type ImportExportActionRef = (typeof IMPORT_EXPORT_ACTIONS)[keyof typeof IMPORT_EXPORT_ACTIONS];
