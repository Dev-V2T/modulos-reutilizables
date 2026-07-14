import type { Document, DocumentStatus } from "../types.js";
import type { Result } from "../result.js";

/**
 * Costura de persistencia que el módulo consumidor implementa (mismo
 * patrón que `AppointmentStore` en `@modulos/scheduling` y
 * `getSupabase(subject)` en `@modulos/crud-kit`): este paquete NUNCA crea
 * un cliente Supabase por su cuenta. `DocumentService` orquesta reglas de
 * negocio sobre este store; el store solo hace I/O.
 */
export interface DocumentStore {
  findById(id: string): Promise<Document | undefined>;
  insert(document: Omit<Document, "id" | "createdAt" | "updatedAt">): Promise<Document>;
  update(id: string, patch: Partial<Document>): Promise<Document | undefined>;
  /**
   * Debe traer documentos cuyo `expiresAt` caiga dentro de la ventana
   * `[from, to]` — usado por el job externo de `autoArchiveOnExpiry` (ver
   * README §"Job de vencimiento") y por reportes de "próximos a vencer".
   * No aplica NINGÚN filtro de acceso: eso es responsabilidad del caller
   * (típicamente un cron con `service_role`, no una request de usuario).
   */
  listExpiringBetween(from: Date, to: Date): Promise<Document[]>;
}

export interface CreateDocumentInput {
  ownerId: string;
  title: string;
  description?: string;
  folderId?: string;
  category?: string;
  tags?: string[];
  expiresAt?: string | null;
  renewalOffsetsDays?: number[];
  autoArchiveOnExpiry?: boolean;
  metadata?: Record<string, unknown>;
}

export interface DocumentServiceConfig {
  store: DocumentStore;
}

export interface DocumentService {
  /**
   * STUB — diseño fijado, implementación pendiente. Debe: (1) validar el
   * input (Zod, en el módulo consumidor o acá si se decide agregar un
   * schema propio), (2) insertar el documento con `status: "draft"`
   * y `currentVersionId: undefined` (todavía no hay contenido — eso lo crea
   * `versioning/version-service.ts` en un segundo paso, nunca en el mismo
   * insert: separar "crear el documento lógico" de "subir su primer
   * contenido" permite, ej., precrear el documento para armar su ACL antes
   * de que exista el archivo), (3) devolver `ok(document)`.
   */
  create(input: CreateDocumentInput): Promise<Result<Document>>;

  /**
   * STUB — diseño fijado. Debe: cargar el documento (`NOT_FOUND` si no
   * existe), actualizar `status` a `nextStatus`, y si `nextStatus ===
   * "archived"`, además cancelar (no borrar) las `RenewalAlert` `pending`
   * asociadas — mismo criterio que `reminders.cancelForAppointment()` en
   * `@modulos/scheduling` (ver `alerts/types.ts`, `AlertStore.cancelForDocument`).
   * Transición inversa (`"archived"` -> `"active"`, "restaurar") es una
   * llamada más a este mismo método, sin un método `restore()` separado —
   * no hay estado adicional que reconstruir.
   */
  setStatus(id: string, nextStatus: DocumentStatus): Promise<Result<Document>>;

  /**
   * STUB — diseño fijado. Debe: cargar el documento, actualizar
   * `expiresAt`/`renewalOffsetsDays`, y — punto central de una
   * "renovación" — cancelar las `RenewalAlert` `pending` calculadas sobre
   * el `expiresAt` VIEJO y reconstruirlas sobre el nuevo (vía
   * `buildAlertsForDocument()` en `alerts/alert-scheduler.ts`). Nunca debe
   * dejar alertas "huérfanas" apuntando a una fecha de vencimiento que ya
   * no es la vigente.
   */
  renew(
    id: string,
    next: { expiresAt: string | null; renewalOffsetsDays?: number[] }
  ): Promise<Result<Document>>;
}

export function createDocumentService(_config: DocumentServiceConfig): DocumentService {
  throw new Error(
    "createDocumentService() no implementado — ver comentarios de diseño en cada método de la interfaz DocumentService."
  );
}
