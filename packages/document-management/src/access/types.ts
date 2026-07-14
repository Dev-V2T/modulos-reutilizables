import type { DocumentAclEntry, DocumentPermission } from "../types.js";

/**
 * Costura de lectura de ACL que el módulo consumidor implementa contra su
 * propia tabla `document_acl_entries` (ver `sql/schema.sql`). Este paquete
 * nunca asume Postgres/Supabase concreto en el núcleo de policies — mismo
 * criterio que `MembershipLookup` en `@modulos/user-management`.
 */
export interface DocumentAclLookup {
  /** Todas las entradas de ACL vigentes para un documento (ya filtradas por
   * `expiresAt` del propio grant, si el store lo soporta — un grant vencido
   * no debe volver acá). */
  listEntriesForDocument(documentId: string): Promise<DocumentAclEntry[]>;
}

/**
 * Extiende `DocumentAclLookup` (lectura, usada por la `PolicyFn`) con las
 * operaciones de escritura que necesita `security/authorized-actions.ts`
 * para exponer "otorgar/revocar acceso a un documento" como Server Action.
 * Separada de `DocumentAclLookup` a propósito: la `PolicyFn` de
 * `policy.ts` NUNCA debería poder escribir ACL (evaluar autorización no
 * debe tener side effects), solo el borde de Server Actions lo necesita.
 */
export interface DocumentAclStore extends DocumentAclLookup {
  grant(entry: Omit<DocumentAclEntry, "id" | "grantedAt">): Promise<DocumentAclEntry>;
  revoke(entryId: string): Promise<void>;
}

/**
 * Costura de resolución de pertenencia a equipo, solo necesaria si el
 * proyecto otorga acceso a `principalType: "team"`. Opcional a propósito
 * (mismo criterio que `TeamResolver` en `@modulos/scheduling`): un proyecto
 * que solo usa ACL de "user"/"role" nunca necesita implementarla.
 */
export interface TeamMembershipResolver {
  isMember(userId: string, teamId: string): Promise<boolean>;
}

export interface DocumentAccessPolicyConfig {
  lookup: DocumentAclLookup;
  teamMembershipResolver?: TeamMembershipResolver;
}

/**
 * Forma mínima de `resource` que espera la PolicyFn de este paquete —
 * cualquier tipo que incluya al menos `id` (ej. `Document` completo) sirve.
 * `ownerId`, si se provee, habilita el bypass de dueño (ver decisión 2 del
 * README: el creador de un documento tiene acceso total implícito, sin
 * necesitar una fila propia en `DocumentAclEntry`).
 */
export interface DocumentAccessResource {
  id: string;
  ownerId?: string;
}

export type { DocumentAclEntry, DocumentPermission };
