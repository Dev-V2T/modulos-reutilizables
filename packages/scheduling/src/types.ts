/**
 * Tipos centrales del dominio de agendamiento. Ver README §"Estructura de
 * datos" para el mapeo a tablas SQL de referencia (`sql/schema.sql`) y
 * §"Decisiones y supuestos" para el razonamiento detrás de cada elección.
 */

/** ISO 8601 con offset u "Z". Alias solo por legibilidad, no un branded type
 * (se evaluó y se descartó — ver README, decisión de recurrencia/tiempo). */
export type IsoDateTime = string;

/** Identificador IANA de zona horaria, ej. "America/Argentina/Buenos_Aires". */
export type IanaTimeZone = string;

/**
 * Estado del turno. String abierto con autocompletado (mismo patrón que
 * `Channel` en `@modulos/notifications` y `ActionRef` en `security-core`):
 * agregar un estado de negocio nuevo (ej. "en_espera") nunca requiere tocar
 * un enum compartido.
 */
export type AppointmentStatus =
  | "scheduled"
  | "confirmed"
  | "cancelled"
  | "completed"
  | "no_show"
  | (string & {});

export interface TimeRange {
  /** Siempre UTC en el borde de persistencia/comparación — ver README. */
  startsAt: IsoDateTime;
  endsAt: IsoDateTime;
}

/**
 * Un turno/cita. Si `recurrenceRuleId` está presente, esta fila representa
 * la ocurrencia BASE de una serie recurrente (no cada instancia futura) — ver
 * `AppointmentInstance` y README §"Recurrencia".
 */
export interface Appointment extends TimeRange {
  id: string;
  /** Dueño del turno a efectos de visibilidad (típicamente el vendedor/asesor
   * asignado). Es la columna que filtra la RLS de "own" — ver sql/schema.sql. */
  ownerId: string;
  /** Zona horaria en la que el turno tiene sentido de negocio (ej. la del
   * local/sucursal), independiente de la zona del viewer. */
  timeZone: IanaTimeZone;
  status: AppointmentStatus;
  title: string;
  description?: string;
  /** Cliente/contacto asociado, si el proyecto consumidor modela eso — este
   * paquete no conoce la forma de esa entidad, solo guarda su id. */
  subjectRef?: string;
  /** Recursos físicos/lógicos involucrados (sala, línea, equipo), si aplica. */
  resourceIds?: string[];
  recurrenceRuleId?: string;
  /** Metadata de negocio libre, nunca interpretada por este paquete. */
  metadata?: Record<string, unknown>;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

/**
 * Regla de recurrencia en formato RRULE (RFC 5545), ej.
 * "FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20261231T235959Z". Ver README para por qué
 * se adoptó el estándar en vez de un modelo propio.
 */
export interface RecurrenceRule {
  id: string;
  appointmentId: string;
  rrule: string;
  /** Fechas excluidas de la serie (formato EXDATE de iCalendar), ej. un
   * feriado puntual dentro de una recurrencia semanal. */
  exceptionDates?: IsoDateTime[];
}

/**
 * Una ocurrencia materializada de una serie recurrente. Se generan/actualizan
 * por una ventana rodante (ver README, no infinita) para permitir overrides
 * puntuales (mover/cancelar SOLO esa fecha) sin tocar la regla base.
 */
export interface AppointmentInstance extends TimeRange {
  id: string;
  appointmentId: string;
  recurrenceRuleId: string;
  status: AppointmentStatus;
  /** true si esta instancia fue modificada respecto a lo que generaría la
   * regla base (hora movida, cancelada individualmente, etc.). */
  isOverride: boolean;
}

/** Canal de recordatorio. String abierto, mismo criterio que `AppointmentStatus`. */
export type ReminderChannel = "email" | "sms" | "push" | (string & {});

export type ReminderStatus = "pending" | "sent" | "failed" | "cancelled";

/**
 * Un recordatorio programado para un turno. No incluye contenido de mensaje
 * (eso es responsabilidad de la plantilla del lado de notificaciones) — ver
 * README, "Reminders desacoplado de @modulos/notifications".
 */
export interface Reminder {
  id: string;
  appointmentId: string;
  channel: ReminderChannel;
  /** Minutos antes de `startsAt` en que debe dispararse, ej. 1440 (24h), 60. */
  offsetMinutesBeforeStart: number;
  /** Momento absoluto calculado a partir de `offsetMinutesBeforeStart` y el
   * `startsAt` del turno — se recalcula si el turno se reagenda. */
  sendAt: IsoDateTime;
  status: ReminderStatus;
  /** Id de plantilla de notificación a usar (referenciado por string, igual
   * que `plantillaId` en `@modulos/notifications` — este paquete no conoce
   * su contenido). */
  templateId: string;
}

/** Ventana de disponibilidad de un `ownerId`/recurso, para computar huecos libres. */
export interface AvailabilityWindow extends TimeRange {
  ownerId: string;
  resourceId?: string;
}

export interface ConflictCheckOptions {
  /** Minutos de colchón obligatorio entre turnos consecutivos. Default: 0 —
   * ver README, decisión de no hardcodear un buffer. */
  bufferMinutes?: number;
}

/** Scope de visibilidad resuelto para un subject en una consulta de turnos.
 * Ver `src/visibility/types.ts` para el contrato completo. */
export type VisibilityScope = "own" | "team" | "all" | "none";
