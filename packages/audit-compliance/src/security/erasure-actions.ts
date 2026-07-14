import "server-only";
import { z } from "zod";
import { authedAction, type ActionDeps, type ActionRef, type Subject } from "@modulos/security-core";
import { strictObject } from "@modulos/security-core/validation";
import { erasePersonalData, type ErasureServiceConfig } from "../erasure/erasure-service.js";
import type { ErasureResult } from "../erasure/types.js";

export interface SelfErasureActionConfig {
  action: ActionRef;
  erasureConfig: ErasureServiceConfig;
  /** Por defecto `true`: borrar los propios datos ("derecho al olvido") es
   * DESTRUCTIVO E IRREVERSIBLE (típicamente implica además dar de baja la
   * cuenta) — se exige re-autenticación fresca (MFA step-up) por defecto,
   * incluso para el propio titular. Poner en `false` solo si la app ya
   * gatea la confirmación por otro medio equivalente (ej. re-ingreso de
   * contraseña + email de confirmación) — no recomendado como único gate. */
  requireMfa?: boolean;
  deps?: ActionDeps;
}

/**
 * Server Action self-service: el titular autenticado pide el borrado/
 * anonimizado de SUS PROPIOS datos personales. Cada `ErasableResource`
 * configurado decide por sí mismo si hay un legal hold que lo excluye o lo
 * limita a anonimizado (ver `erasure/erasure-service.ts`) — este wrapper NO
 * tiene ni necesita conocimiento de qué recursos existen, solo orquesta la
 * llamada autorizada.
 */
export function createSelfErasureAction(config: SelfErasureActionConfig) {
  const schema = strictObject({});

  const action = authedAction<z.infer<typeof schema>, undefined, ErasureResult>(
    {
      action: config.action,
      schema,
      requireMfa: config.requireMfa ?? true,
      auditMetadata: () => ({ viaErasureAction: "self" }),
      handler: async (_input, _resource, subject: Subject) =>
        erasePersonalData(subject.id, config.erasureConfig, { actorId: subject.id }),
    },
    config.deps ?? {}
  );

  return (raw: unknown) => action(raw);
}

export interface AdminErasureActionConfig {
  /** Permiso administrativo separado del self-service (ej.
   * "gdpr:admin:erase") — borrar los datos de UN TERCERO es la operación más
   * sensible de todo este paquete. */
  action: ActionRef;
  erasureConfig: ErasureServiceConfig;
  requireMfa?: boolean;
  deps?: ActionDeps;
}

/**
 * Server Action administrativa: un operador con permiso elevado ejecuta el
 * borrado/anonimizado de los datos personales de un titular arbitrario
 * (`subjectId` explícito). `requireMfa` por defecto `true`, sin excepción
 * recomendada.
 */
export function createAdminErasureAction(config: AdminErasureActionConfig) {
  const schema = strictObject({
    subjectId: z.uuid({ message: "Identificador de titular inválido." }),
  });

  const action = authedAction<z.infer<typeof schema>, undefined, ErasureResult>(
    {
      action: config.action,
      schema,
      requireMfa: config.requireMfa ?? true,
      auditMetadata: (input) => ({ viaErasureAction: "admin", targetSubjectId: input.subjectId }),
      handler: async (input, _resource, subject: Subject) =>
        erasePersonalData(input.subjectId, config.erasureConfig, { actorId: subject.id }),
    },
    config.deps ?? {}
  );

  return (raw: unknown) => action(raw);
}
