import "server-only";
import { z } from "zod";
import { authedAction, type ActionDeps, type ActionRef, type Subject } from "@modulos/security-core";
import { strictObject } from "@modulos/security-core/validation";
import { exportPersonalData, type ExportServiceConfig } from "../erasure/export-service.js";
import type { DataExportBundle } from "../erasure/types.js";

export interface SelfDataExportActionConfig {
  action: ActionRef;
  /** Instancia ya armada (`resources` + `auditSink` REAL de `security-core`) —
   * arma esto una sola vez a nivel de módulo, no en cada invocación. */
  exportConfig: ExportServiceConfig;
  /** Por defecto `false`: el titular pidiendo SU PROPIO export ya pasó por
   * `getUser()`/`can()` — exigir además un step-up de MFA fresco para ver
   * los propios datos es una fricción que la mayoría de las apps no impone
   * (a diferencia del borrado, ver `erasure-actions.ts`). Poner en `true` si
   * el export incluye datos especialmente sensibles (ej. historial médico,
   * datos financieros). */
  requireMfa?: boolean;
  deps?: ActionDeps;
}

/**
 * Server Action self-service: el titular autenticado exporta SUS PROPIOS
 * datos personales ("derecho de acceso"/DSAR). `subjectId` siempre es
 * `subject.id` real, nunca algo que el cliente pueda elegir.
 */
export function createSelfDataExportAction(config: SelfDataExportActionConfig) {
  const schema = strictObject({});

  const action = authedAction<z.infer<typeof schema>, undefined, DataExportBundle>(
    {
      action: config.action,
      schema,
      requireMfa: config.requireMfa ?? false,
      auditMetadata: () => ({ viaExportAction: "self" }),
      handler: async (_input, _resource, subject: Subject) =>
        exportPersonalData(subject.id, config.exportConfig, { actorId: subject.id }),
    },
    config.deps ?? {}
  );

  return (raw: unknown) => action(raw);
}

export interface AdminDataExportActionConfig {
  /** Debe ser un permiso administrativo separado del self-service (ej.
   * "gdpr:admin:export") — acceder al export completo de datos personales de
   * UN TERCERO es una operación altamente sensible. */
  action: ActionRef;
  exportConfig: ExportServiceConfig;
  requireMfa?: boolean;
  deps?: ActionDeps;
}

/**
 * Server Action administrativa: un operador con permiso elevado exporta los
 * datos personales de un titular arbitrario (`subjectId` explícito).
 * `requireMfa` por defecto `true` — a diferencia del self-service, acá SIEMPRE
 * se exige re-autenticación fresca: es el escenario exacto que motiva el
 * step-up de MFA en `security-core` (acceso a datos ajenos sensibles).
 */
export function createAdminDataExportAction(config: AdminDataExportActionConfig) {
  const schema = strictObject({
    subjectId: z.uuid({ message: "Identificador de titular inválido." }),
  });

  const action = authedAction<z.infer<typeof schema>, undefined, DataExportBundle>(
    {
      action: config.action,
      schema,
      requireMfa: config.requireMfa ?? true,
      auditMetadata: (input) => ({ viaExportAction: "admin", targetSubjectId: input.subjectId }),
      handler: async (input, _resource, subject: Subject) =>
        exportPersonalData(input.subjectId, config.exportConfig, { actorId: subject.id }),
    },
    config.deps ?? {}
  );

  return (raw: unknown) => action(raw);
}
