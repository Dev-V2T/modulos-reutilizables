import "server-only";
import { z, type ZodType } from "zod";
import {
  authedAction,
  AppError,
  type ActionDeps,
  type ActionRef,
  type ErrorCode,
} from "@modulos/security-core";

import type { DeduplicationErrorCode } from "../result.js";
import type { ContactMergeStore } from "../core/merge.js";
import type { DuplicateGroup, MergePlan } from "../types.js";

/**
 * Mismo criterio que `toSecurityCoreErrorCode()` en
 * `@modulos/scheduling/security/authorized-actions.ts`: el núcleo usa su
 * propio `DeduplicationErrorCode`; solo este borde (que cruza a
 * `security-core` vía `authedAction()`) lo reduce al vocabulario cerrado de
 * `ErrorCode`. `TENANT_MISMATCH` (específico de este paquete, ver
 * `core/tenant-guard.ts`) se mapea a `FORBIDDEN`: de cara al cliente de la
 * Server Action, un intento de operar sobre datos de otro tenant debe verse
 * exactamente igual que cualquier otro acceso no autorizado — no filtrar
 * que la causa específica fue un cruce de tenant (ver README, decisión 1,
 * y la nota sobre "nunca distinguir NOT_FOUND de FORBIDDEN" documentada por
 * las guías de RLS consultadas).
 */
function toSecurityCoreErrorCode(code: DeduplicationErrorCode): ErrorCode {
  switch (code) {
    case "VALIDATION_ERROR":
      return "VALIDATION_ERROR";
    case "NOT_FOUND":
      return "NOT_FOUND";
    case "CONFLICT":
      return "CONFLICT";
    case "FORBIDDEN":
      return "FORBIDDEN";
    case "TENANT_MISMATCH":
      return "FORBIDDEN";
    case "INTERNAL_ERROR":
      return "INTERNAL_ERROR";
    default: {
      const _exhaustive: never = code;
      return _exhaustive;
    }
  }
}

const reviewGroupSchema = z.strictObject({
  groupId: z.uuid(),
  decision: z.enum(["confirmed_duplicate", "dismissed_not_duplicate"]),
});

export interface ReviewGroupActionConfig {
  /** ActionRef, ej. "deduplication.duplicates.review". */
  reviewAction: ActionRef;
  /** Carga el grupo por id, ya filtrado por tenant por el caller (ver
   * `loadResource` de `authedAction()`: recibe `input` y `subject`, es
   * responsabilidad del proyecto consumidor resolver `subject` a un
   * `tenantId` y pasarlo a su propio store con ese filtro). */
  loadGroup: (groupId: string) => Promise<DuplicateGroup | undefined>;
  applyDecision: (
    group: DuplicateGroup,
    decision: "confirmed_duplicate" | "dismissed_not_duplicate"
  ) => Promise<DuplicateGroup>;
  deps?: ActionDeps;
}

/**
 * STUB de composición — mismo espíritu que `createScheduleAppointmentAction()`
 * en `@modulos/scheduling`: el cableado (Zod -> loadResource -> can() ->
 * handler -> Result de security-core) es correcto en TIPOS y en DISEÑO, pero
 * `config.loadGroup()`/`config.applyDecision()` siguen siendo responsabilidad
 * del proyecto consumidor (o de un store aún no implementado). Confirmar o
 * descartar un grupo NO requiere `requireMfa` — a diferencia de
 * `createMergeContactsAction()` de más abajo, esta acción no escribe sobre
 * los contactos reales todavía.
 */
export function createReviewGroupAction(config: ReviewGroupActionConfig) {
  const action = authedAction<z.infer<typeof reviewGroupSchema>, DuplicateGroup, DuplicateGroup>(
    {
      action: config.reviewAction,
      schema: reviewGroupSchema,
      loadResource: (input) => config.loadGroup(input.groupId),
      auditMetadata: (input) => ({ groupId: input.groupId, decision: input.decision }),
      handler: async (input, group) => config.applyDecision(group, input.decision),
    },
    config.deps ?? {}
  );

  return (raw: unknown) => action(raw);
}

const mergeContactsSchema = z.strictObject({
  groupId: z.uuid(),
}) satisfies ZodType<{ groupId: string }>;

export interface MergeContactsActionConfig {
  /** ActionRef, ej. "deduplication.duplicates.merge". */
  mergeAction: ActionRef;
  loadGroup: (groupId: string) => Promise<DuplicateGroup | undefined>;
  buildPlan: (group: DuplicateGroup) => Promise<MergePlan>;
  store: ContactMergeStore;
  deps?: ActionDeps;
}

/**
 * STUB — a diferencia de `createReviewGroupAction()`, esta acción SÍ
 * requiere MFA fresco (`requireMfa: true` en la config de `authedAction()`):
 * fusionar dos contactos es una operación destructiva/irreversible sobre
 * datos de clientes reales (ver README, decisión 5) — se recomienda
 * exigir el mismo step-up de AAL2 que `security-core` ya expone para
 * cualquier acción sensible del proyecto consumidor (`isFreshAAL2()` /
 * `AAL2_FRESHNESS_MS` de `@modulos/security-core/auth`), en vez de
 * inventar un mecanismo de confirmación paralelo.
 */
export function createMergeContactsAction(config: MergeContactsActionConfig) {
  const action = authedAction<z.infer<typeof mergeContactsSchema>, DuplicateGroup, unknown>(
    {
      action: config.mergeAction,
      schema: mergeContactsSchema,
      requireMfa: true,
      loadResource: (input) => config.loadGroup(input.groupId),
      auditMetadata: (input) => ({ groupId: input.groupId }),
      handler: async (_input, group, subject) => {
        const plan = await config.buildPlan(group);
        const result = await config.store.applyMergePlan(group.tenantId, plan);
        if (!result.ok) {
          throw new AppError(
            toSecurityCoreErrorCode(result.error.code),
            result.error.message,
            result.error.fieldErrors
          );
        }
        return { result: result.data, mergedBy: subject.id };
      },
    },
    config.deps ?? {}
  );

  return (raw: unknown) => action(raw);
}
