import type { TicketPriority } from "./types.js";

/** Objetivos de SLA en minutos para una prioridad dada. */
export interface SlaTargetMinutes {
  readonly firstResponseMinutes: number;
  readonly resolutionMinutes: number;
}

export type SlaPolicy = Readonly<Record<TicketPriority, SlaTargetMinutes>>;

/**
 * Política de SLA por defecto — línea de base razonable citada por guías de
 * SLA de mesas de ayuda (ver README, fuentes de diseño), NO un valor
 * contractual real: cualquier proyecto consumidor con un SLA firmado con
 * clientes debe proveer su propia `SlaPolicy` (este objeto es solo el
 * fallback si el consumidor no define una).
 */
export const DEFAULT_SLA_POLICY: SlaPolicy = {
  urgent: { firstResponseMinutes: 30, resolutionMinutes: 4 * 60 },
  high: { firstResponseMinutes: 60, resolutionMinutes: 8 * 60 },
  medium: { firstResponseMinutes: 4 * 60, resolutionMinutes: 24 * 60 },
  low: { firstResponseMinutes: 8 * 60, resolutionMinutes: 72 * 60 },
};

export interface SlaDueDates {
  readonly slaFirstResponseDueAt: Date;
  readonly slaResolutionDueAt: Date;
}

/**
 * Calcula las fechas límite de SLA a partir de la prioridad y el momento de
 * creación del ticket. Función pura (sin I/O): el llamador decide cuándo
 * invocarla (típicamente en el `persist` de `createTicket`) y qué política
 * usar.
 *
 * Deliberadamente NO considera horario laboral / feriados ("business
 * hours") — calcula sobre tiempo de reloj corrido (24/7). Ver README,
 * "Decisiones y supuestos": es la opción más simple y predecible por
 * defecto; un proyecto que necesite SLA en horario laboral debe envolver
 * esta función o reemplazarla, no algo que este paquete pueda asumir de
 * forma segura sin conocer la zona horaria/calendario del negocio
 * consumidor.
 */
export function computeSlaDueDates(
  priority: TicketPriority,
  createdAt: Date,
  policy: SlaPolicy = DEFAULT_SLA_POLICY
): SlaDueDates {
  const target = policy[priority];
  return {
    slaFirstResponseDueAt: new Date(createdAt.getTime() + target.firstResponseMinutes * 60_000),
    slaResolutionDueAt: new Date(createdAt.getTime() + target.resolutionMinutes * 60_000),
  };
}

/**
 * `true` si `now` ya superó el límite de primera respuesta y todavía no
 * hubo una (`firstRespondedAt` es `null`). Pensada para un job/cron externo
 * (fuera de alcance de este paquete) que recorra tickets abiertos y dispare
 * alertas/escalamiento — ver README §"Decisiones y supuestos" sobre por qué
 * ese job no se implementa acá.
 */
export function isFirstResponseBreached(input: {
  slaFirstResponseDueAt: Date | null;
  firstRespondedAt: Date | null;
  now?: Date;
}): boolean {
  if (!input.slaFirstResponseDueAt || input.firstRespondedAt) return false;
  return (input.now ?? new Date()) > input.slaFirstResponseDueAt;
}

/** Análogo a `isFirstResponseBreached` pero para el límite de resolución. */
export function isResolutionBreached(input: {
  slaResolutionDueAt: Date | null;
  resolvedAt: Date | null;
  now?: Date;
}): boolean {
  if (!input.slaResolutionDueAt || input.resolvedAt) return false;
  return (input.now ?? new Date()) > input.slaResolutionDueAt;
}
