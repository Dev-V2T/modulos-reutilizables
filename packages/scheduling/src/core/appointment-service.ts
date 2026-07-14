import type { Appointment, ConflictCheckOptions, TimeRange, VisibilityScope } from "../types.js";
import type { Result } from "../result.js";

/**
 * Costura de persistencia que el módulo consumidor implementa (mismo patrón
 * que `getSupabase(subject)` en `@modulos/crud-kit` y `IdempotencyStore` en
 * `@modulos/notifications`): este paquete NUNCA crea un cliente Supabase por
 * su cuenta ni sabe nada de `next/headers`/cookies en el núcleo. Cada método
 * recibe ya el filtro de visibilidad resuelto (ver `visibility/scope.ts`) —
 * el store es responsable de aplicarlo a la query real (o de confiar en que
 * la RLS de Postgres lo aplique de todos modos como límite real).
 */
export interface AppointmentStore {
  findById(id: string): Promise<Appointment | undefined>;
  /** `ownerIds: undefined` significa "sin restricción adicional de owner"
   * (scope "all"); un array vacío NUNCA debe interpretarse como "sin
   * restricción" — debe traer cero filas (ver README, visibilidad). */
  listInRange(range: TimeRange, ownerIds: string[] | undefined): Promise<Appointment[]>;
  insert(appointment: Omit<Appointment, "id" | "createdAt" | "updatedAt">): Promise<Appointment>;
  update(id: string, patch: Partial<Appointment>): Promise<Appointment | undefined>;
}

export interface AppointmentServiceConfig {
  store: AppointmentStore;
  conflictOptions?: ConflictCheckOptions;
}

export interface CreateAppointmentInput {
  ownerId: string;
  startsAt: string;
  endsAt: string;
  timeZone: string;
  title: string;
  description?: string;
  subjectRef?: string;
  resourceIds?: string[];
  metadata?: Record<string, unknown>;
}

export interface AppointmentService {
  /**
   * Debe: (1) validar el input (Zod, en el módulo consumidor o acá si se
   * decide agregar un schema propio), (2) traer turnos existentes del mismo
   * `ownerId`/`resourceIds` en un rango acotado alrededor del candidato
   * (ej. mismo día +/- buffer), (3) correr `findConflicts()` — si hay
   * conflictos, devolver `err("CONFLICT", ..., { conflicts })` SIN llamar a
   * `store.insert()`, (4) si no hay conflictos, insertar y devolver
   * `ok(appointment)`. Ver README sobre por qué esto NO reemplaza el
   * `EXCLUDE` constraint de Postgres (defensa en profundidad, no el único
   * control).
   */
  create(input: CreateAppointmentInput): Promise<Result<Appointment>>;

  /**
   * Debe: cargar el turno (`NOT_FOUND` si no existe), correr la misma
   * detección de conflictos que `create()` mas excluyendo al propio turno
   * de la comparación, y aplicar el `update()` si no hay solapamiento.
   * Reagendar un turno que forma parte de una serie recurrente debe crear
   * (u overridear) su `AppointmentInstance` puntual, no tocar la regla base
   * — ver `core/recurrence.ts`.
   */
  reschedule(
    id: string,
    next: Pick<TimeRange, "startsAt" | "endsAt">
  ): Promise<Result<Appointment>>;

  /** Debe marcar `status: "cancelled"` y cancelar los recordatorios
   * `pending` asociados (ver `reminders/reminder-scheduler.ts`). */
  cancel(id: string, reason?: string): Promise<Result<Appointment>>;

  /**
   * Debe combinar `scope`/`ownerIds` (ya resueltos por
   * `resolveVisibilityScope()` en `visibility/scope.ts` — este método NO
   * vuelve a consultar permisos) con `store.listInRange()`. Si
   * `scope === "none"`, debe devolver `ok([])` sin llamar al store.
   */
  listForScope(
    range: TimeRange,
    scope: VisibilityScope,
    ownerIds: string[] | undefined
  ): Promise<Result<Appointment[]>>;
}

/**
 * STUB — diseño fijado (contrato de `AppointmentService` arriba),
 * implementación pendiente. Ver comentarios de cada método para el
 * algoritmo previsto.
 */
export function createAppointmentService(_config: AppointmentServiceConfig): AppointmentService {
  throw new Error(
    "createAppointmentService() no implementado — ver comentarios de diseño en AppointmentService"
  );
}
