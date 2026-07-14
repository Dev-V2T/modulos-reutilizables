/**
 * Barrel público de crud-kit. Un solo entry point (a diferencia de
 * security-core, que expone subpaths): crud-kit es una capa fina con una
 * sola responsabilidad (el factory de recurso CRUD), así que no hay
 * necesidad de segmentar la superficie pública en subpaths.
 */
export { createCrudResource } from "./crud-resource.js";

export type {
  AuditConfig,
  CrudResource,
  CrudResourceConfig,
  CursorPage,
  ListInput,
  LoadResourceCtx,
  OffsetPage,
  PaginationInput,
  SortDir,
  SortPreset,
  SupabaseQueryBuilder,
} from "./types.js";

// Reexportados para conveniencia de los módulos consumidores: encoding y
// decoding de cursores, y los helpers de paginación por offset, por si un
// módulo necesita construir su propia UI de paginación (ej. un botón
// "siguiente" que arme el próximo `pagination.cursor` a mano) sin
// reimplementar el mismo base64url/JSON que usa el factory internamente.
export { decodeCursor, encodeCursor } from "./pagination/cursor.js";
export { clampPage, clampPageSize, offsetRange } from "./pagination/offset.js";
export { buildSelect } from "./query/select.js";
export { resolveSortPreset } from "./query/sort.js";
