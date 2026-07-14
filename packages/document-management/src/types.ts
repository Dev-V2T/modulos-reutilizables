/**
 * Tipos centrales del dominio de gestión documental. Ver README
 * §"Estructura de datos" para el mapeo a tablas SQL de referencia
 * (`sql/schema.sql`) y §"Decisiones y supuestos" para el razonamiento
 * detrás de cada elección.
 */

/** ISO 8601 con offset u "Z". Alias solo por legibilidad (mismo criterio
 * documentado en `@modulos/scheduling`: se evaluó un branded type y se
 * descartó por el costo de conversión en cada borde sin beneficio real de
 * tipo, dado que toda comparación pasa por `new Date(...)`). */
export type IsoDateTime = string;

/**
 * Estado del documento. String abierto con autocompletado (mismo patrón que
 * `AppointmentStatus` en `@modulos/scheduling` y `ActionRef` en
 * `security-core`): agregar un estado de negocio nuevo nunca requiere tocar
 * un enum compartido.
 *
 * - "draft": recién creado, sin versión activa todavía (o versión aún no
 *   publicada para los principals con acceso "view").
 * - "active": tiene una versión vigente y no está vencido.
 * - "expired": `expiresAt` ya pasó. Se llega acá vía `autoArchiveOnExpiry`
 *   (ver `core/expiration.ts`) o manualmente.
 * - "archived": retirado de circulación por decisión humana (no por
 *   vencimiento). Nunca se borra físicamente — ver decisión 5 del README.
 */
export type DocumentStatus = "draft" | "active" | "expired" | "archived" | (string & {});

/**
 * Un documento lógico (la "carpeta de una sola cosa": un contrato, una
 * póliza, un certificado). Su contenido real vive en `DocumentVersion` —
 * este registro es metadata + el puntero a la versión vigente.
 */
export interface Document {
  id: string;
  /** Creador/responsable primario. Tiene acceso total implícito (ver
   * decisión 2 del README) — no requiere una fila en `DocumentAclEntry`. */
  ownerId: string;
  /**
   * Agrupación de UI únicamente (ej. "Contratos > Proveedores"). NUNCA
   * consultado por la policy de acceso ni por RLS — ver decisión 1 del
   * README, que es el punto central de este paquete: el control de acceso
   * es por documento, no por carpeta. `undefined` es válido (documento sin
   * carpeta asignada).
   */
  folderId?: string;
  title: string;
  description?: string;
  category?: string;
  tags?: string[];
  status: DocumentStatus;
  /** `undefined` en un documento recién creado sin ninguna versión subida
   * todavía (estado "draft"). */
  currentVersionId?: string;
  /** `null`/`undefined` significa "sin vencimiento" — ver
   * `core/expiration.ts`, que trata ambos como equivalentes. */
  expiresAt?: IsoDateTime | null;
  /**
   * Días de anticipación sobre `expiresAt` en los que corresponde generar
   * una `RenewalAlert`, ej. `[30, 15, 1]`. Ignorado si `expiresAt` es
   * `null`/`undefined`. Default sugerido documentado en README (no
   * hardcodeado acá: cada organización tiene su propia política de
   * anticipación).
   */
  renewalOffsetsDays?: number[];
  /** Si `true`, un job externo (no incluido en este paquete — ver
   * decisión 6 del README) puede mover el documento a "expired"
   * automáticamente al pasar `expiresAt`. Si `false`, el vencimiento solo
   * se refleja en `computeDocumentExpirationStatus()` (derivado, de
   * lectura) sin tocar `status` hasta que un humano archive. */
  autoArchiveOnExpiry?: boolean;
  /** Metadata de negocio libre, nunca interpretada por este paquete. */
  metadata?: Record<string, unknown>;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

export type DocumentVersionStatus = "active" | "superseded" | "deleted";

/**
 * Una versión inmutable de un documento. Nunca se edita in-place: cada
 * cambio de contenido crea una fila nueva con `versionNumber` incrementado
 * (ver decisión 4 del README — versionado lineal, sin ramas). El puntero
 * `Document.currentVersionId` es lo único mutable del lado de "cuál es la
 * vigente".
 */
export interface DocumentVersion {
  id: string;
  documentId: string;
  /** Monotónico por documento, arranca en 1. Nunca se reutiliza (ni tras
   * un `rollback` — ver `versioning/version-service.ts`). */
  versionNumber: number;
  /** Path dentro de Supabase Storage. Nunca el nombre de archivo crudo del
   * cliente — mismo criterio que `createSignedUploadUrl()` de
   * `@modulos/security-core/storage`. */
  storagePath: string;
  mimeType: string;
  sizeBytes: number;
  /** SHA-256 en hex del contenido, calculado en servidor (nunca confiado
   * del cliente). Permite detectar re-subidas idénticas antes de crear una
   * versión redundante — ver README, decisión 4. */
  checksumSha256: string;
  status: DocumentVersionStatus;
  /** Nota de cambio opcional provista por quien sube la versión (ej. "Renovado
   * con nueva fecha de vencimiento 2027-01-01"). */
  changeNote?: string;
  createdBy: string;
  createdAt: IsoDateTime;
}

/**
 * Tipo de principal al que se le puede otorgar acceso a un documento.
 * "team" requiere una costura de resolución inyectable (`TeamMembershipResolver`
 * en `access/types.ts`) — este paquete no asume ningún modelo de equipos,
 * mismo criterio que `TeamResolver` en `@modulos/scheduling`.
 */
export type PrincipalType = "user" | "role" | "team";

/**
 * Nivel de acceso otorgado sobre UN documento puntual. Deliberadamente NO
 * incluye "download"/"print" como permisos separados de "view" (ver
 * decisión 3 del README: granularidad más fina que esta se resuelve del
 * lado de UI/watermarking, no en el modelo de ACL).
 */
export type DocumentPermission = "view" | "edit" | "manage_acl" | "delete";

/**
 * Una entrada de ACL por documento — el corazón de "control de acceso por
 * documento, no solo por carpeta". Siempre ADITIVA (otorga, nunca
 * deniega) — ver decisión 3 del README sobre por qué este paquete no
 * soporta entradas de tipo "deny".
 */
export interface DocumentAclEntry {
  id: string;
  documentId: string;
  principalType: PrincipalType;
  /** `userId`, nombre de rol (debe coincidir con `subject.roles` de
   * security-core), o `teamId` según `principalType`. */
  principalId: string;
  permission: DocumentPermission;
  grantedBy: string;
  grantedAt: IsoDateTime;
  /** Vencimiento opcional del propio grant (ej. acceso temporal de un
   * auditor externo). `undefined` = grant sin vencimiento. */
  expiresAt?: IsoDateTime;
}

/**
 * Estado de vencimiento DERIVADO (nunca persistido) de un documento en un
 * instante dado — ver `core/expiration.ts`.
 */
export type DocumentExpirationStatus = "no_expiration" | "active" | "expiring_soon" | "expired";

export type RenewalAlertStatus = "pending" | "sent" | "failed" | "cancelled";

/** Canal de alerta. String abierto, mismo criterio que `DocumentStatus`. */
export type RenewalAlertChannel = "email" | "sms" | "push" | (string & {});

/**
 * Una alerta de renovación programada para un documento. Análoga a
 * `Reminder` en `@modulos/scheduling`, pero calculada sobre
 * `Document.expiresAt` en vez de `Appointment.startsAt`, y "hacia atrás"
 * (offsets en DÍAS, no minutos — la granularidad de negocio de un
 * vencimiento documental es de días, no de horas).
 */
export interface RenewalAlert {
  id: string;
  documentId: string;
  offsetDays: number;
  sendAt: IsoDateTime;
  channel: RenewalAlertChannel;
  status: RenewalAlertStatus;
  /** Id de plantilla de notificación — este paquete no conoce su
   * contenido, mismo criterio que `templateId` en `Reminder`. */
  templateId: string;
}
