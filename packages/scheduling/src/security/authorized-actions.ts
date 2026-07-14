import "server-only";
import { z, type ZodType } from "zod";
import {
  authedAction,
  AppError,
  type ActionDeps,
  type ActionRef,
  type Subject,
  type ErrorCode,
} from "@modulos/security-core";

import type { AppointmentService, CreateAppointmentInput } from "../core/appointment-service.js";
import type { Appointment } from "../types.js";
import type { SchedulingErrorCode } from "../result.js";
import { resolveVisibilityScope } from "../visibility/scope.js";
import type { TeamResolver } from "../visibility/types.js";

/**
 * Mismo criterio que `toSecurityCoreErrorCode()` en
 * `@modulos/notifications/src/security/authorized-send.ts`: el núcleo usa su
 * propio `SchedulingErrorCode`; solo este borde (que cruza a un cliente vía
 * `authedAction()`) lo reduce al vocabulario cerrado de `security-core`.
 */
function toSecurityCoreErrorCode(code: SchedulingErrorCode): ErrorCode {
  switch (code) {
    case "VALIDATION_ERROR":
      return "VALIDATION_ERROR";
    case "NOT_FOUND":
      return "NOT_FOUND";
    case "CONFLICT":
      return "CONFLICT";
    case "FORBIDDEN":
      return "FORBIDDEN";
    case "INTERNAL_ERROR":
      return "INTERNAL_ERROR";
    default: {
      const _exhaustive: never = code;
      return _exhaustive;
    }
  }
}

const createAppointmentSchema = z.strictObject({
  ownerId: z.string().min(1),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  timeZone: z.string().min(1),
  title: z.string().min(1).max(200),
  description: z.string().max(2000).optional(),
  subjectRef: z.string().min(1).optional(),
  resourceIds: z.array(z.string().min(1)).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
}) satisfies ZodType<CreateAppointmentInput>;

export interface CreateScheduleActionConfig {
  /** `ActionRef` para crear turnos, ej. "scheduling.appointments.create". */
  createAction: ActionRef;
  service: AppointmentService;
  deps?: ActionDeps;
}

export interface CancelAppointmentActionConfig {
  /** `ActionRef` para cancelar, ej. "scheduling.appointments.cancel". */
  cancelAction: ActionRef;
  service: AppointmentService;
  deps?: ActionDeps;
}

/**
 * STUB de composición — el "cableado" (Zod -> can() -> handler -> Result de
 * security-core) sigue el patrón real de `authedAction()`, pero
 * `config.service.create()`/`.cancel()` siguen siendo stubs en
 * `core/appointment-service.ts`: esta función es correcta en TIPOS y en
 * DISEÑO, pero invocarla en runtime hoy propaga el error "no implementado"
 * del servicio subyacente. Se deja así (en vez de un stub que solo lanza)
 * para documentar EXACTAMENTE cómo se espera que se integre `security-core`
 * una vez que `appointment-service.ts` tenga cuerpo real.
 */
export function createScheduleAppointmentAction(config: CreateScheduleActionConfig) {
  const action = authedAction<z.infer<typeof createAppointmentSchema>, undefined, Appointment>(
    {
      action: config.createAction,
      schema: createAppointmentSchema,
      auditMetadata: (input) => ({ ownerId: input.ownerId }),
      handler: async (input) => {
        const result = await config.service.create(input);
        if (!result.ok) {
          throw new AppError(
            toSecurityCoreErrorCode(result.error.code),
            result.error.message,
            result.error.fieldErrors
          );
        }
        return result.data;
      },
    },
    config.deps ?? {}
  );

  return (raw: unknown) => action(raw);
}

const cancelAppointmentSchema = z.strictObject({
  id: z.uuid(),
  reason: z.string().max(500).optional(),
});

export function createCancelAppointmentAction(config: CancelAppointmentActionConfig) {
  const action = authedAction<z.infer<typeof cancelAppointmentSchema>, Appointment, Appointment>(
    {
      action: config.cancelAction,
      schema: cancelAppointmentSchema,
      // NOT_FOUND automático si el store no encuentra el turno — ver
      // convención documentada en README de security-core, "Decisiones y
      // supuestos" punto 3 (contrato de loadResource).
      loadResource: async (input) => {
        const existing = await config.service.listForScope(
          { startsAt: "1970-01-01T00:00:00.000Z", endsAt: "9999-12-31T23:59:59.999Z" },
          "all",
          undefined
        );
        if (!existing.ok) return undefined;
        return existing.data.find((a) => a.id === input.id);
      },
      handler: async (input) => {
        const result = await config.service.cancel(input.id, input.reason);
        if (!result.ok) {
          throw new AppError(
            toSecurityCoreErrorCode(result.error.code),
            result.error.message,
            result.error.fieldErrors
          );
        }
        return result.data;
      },
    },
    config.deps ?? {}
  );

  return (raw: unknown) => action(raw);
}

/**
 * A diferencia de create/cancel, `list` no es una mutación gateada por un
 * único `ActionRef`: resuelve el SCOPE de visibilidad del subject
 * (own/team/all/none, ver `visibility/scope.ts`) y lo aplica antes de
 * llamar al servicio. No usa `authedAction()` porque su chequeo de
 * autorización no es "¿puede X?" binario sino "¿CUÁNTO puede ver?" — un
 * `PolicyFn` de `can()` devuelve boolean, no un scope; por eso esta función
 * hace su propia composición en vez de forzar ese contrato.
 */
export interface ListAppointmentsDeps {
  service: AppointmentService;
  listPermissionPrefix: string;
  teamResolver?: TeamResolver;
  /** Debe devolver el `Subject` autenticado actual — ver
   * `getCurrentUser` en `security-core/auth`, mismo contrato. */
  getCurrentUser: () => Promise<Subject>;
}

export function createListAppointmentsAction(deps: ListAppointmentsDeps) {
  return async (range: { startsAt: string; endsAt: string }) => {
    const subject = await deps.getCurrentUser();
    const { scope, ownerIds } = await resolveVisibilityScope(subject, {
      permissionPrefix: deps.listPermissionPrefix,
      teamResolver: deps.teamResolver,
    });

    if (scope === "none") {
      return { ok: true as const, data: [] };
    }

    const effectiveOwnerIds = scope === "own" ? [subject.id] : ownerIds;
    return deps.service.listForScope(range, scope, effectiveOwnerIds);
  };
}
