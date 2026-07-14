/**
 * Contrato de autorización de security-core.
 *
 * El motor (`can()` en policy-engine.ts) es deliberadamente agnóstico de
 * modelo: no asume RBAC, ABAC ni ReBAC. La forma de PolicyFn permite
 * implementar los tres patrones sin cambiar el motor:
 *
 * - RBAC puro: no registrás ninguna PolicyFn para la acción. La sola
 *   pertenencia del permiso (en `subject.permissions`) alcanza — la puerta
 *   de permisos en policy-engine.ts ya lo resuelve como primer filtro.
 * - ABAC: registrás una PolicyFn que compara atributos planos de
 *   `resource`/`ctx` contra el subject (ej.: `resource.ownerId === subject.id`).
 * - ReBAC: registrás una PolicyFn que resuelve una relación/pertenencia —
 *   por ejemplo, recorrer una jerarquía de organizaciones para decidir si
 *   el subject pertenece al árbol dueño del recurso. El motor no distingue
 *   este caso de un ABAC: la diferencia es enteramente responsabilidad de
 *   la PolicyFn registrada.
 *
 * La elección de modelo se hace por acción (por `ActionRef`), no una vez
 * para todo el sistema.
 */

export interface Subject {
  id: string;
  email: string | null;
  /** Claims planos, ej. poblados por un Custom Access Token Hook de Supabase. */
  permissions: readonly string[];
  roles: readonly string[];
  aal: "aal1" | "aal2" | null;
  /**
   * ISO 8601 de la última vez que se verificó AAL2. Ver caveat en
   * auth/session.ts: por defecto se aproxima con `last_sign_in_at`, que no
   * es exactamente "cuándo se verificó el segundo factor" — es la mejor
   * señal disponible sin metadata adicional del lado de Supabase Auth.
   */
  aalAuthenticatedAt: string | null;
}

/** Identificador de acción, ej. "invoices.delete", "org.members.invite". */
export type ActionRef = string;

export interface PolicyContext {
  now: Date;
  [key: string]: unknown;
}

/**
 * Devuelve true si el subject puede ejecutar la acción sobre el resource
 * dado. No debe usarse para señalizar "acceso denegado" vía excepción — eso
 * lo decide el valor booleano devuelto. Lanzar queda reservado a errores de
 * infraestructura genuinos (ej. una falla de red al resolver una relación
 * ReBAC), que authedAction() mapea a Result igual que cualquier otra
 * excepción interna (ver documento de diseño §3.3).
 */
export type PolicyFn<R = unknown> = (
  subject: Subject,
  action: ActionRef,
  resource: R,
  ctx: PolicyContext
) => boolean | Promise<boolean>;
