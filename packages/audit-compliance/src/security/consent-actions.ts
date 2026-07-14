import "server-only";
import { z } from "zod";
import { authedAction, type ActionDeps, type ActionRef, type Subject } from "@modulos/security-core";
import { strictObject } from "@modulos/security-core/validation";
import type { ConsentService } from "../consent/consent-service.js";
import type { ConsentRecord } from "../consent/types.js";

const purposeSchema = z.string().min(1, "El propósito es obligatorio.");
const channelSchema = z.string().min(1, "El canal es obligatorio.");
const statusSchema = z.enum(["granted", "revoked"]);
const policyVersionSchema = z.string().optional();

export interface SelfConsentActionConfig {
  /** `ActionRef` de `security-core` que gatea esta Server Action — debe
   * existir en `subject.permissions` (ej. "consent:self:set", normalmente
   * un permiso que TODO usuario autenticado tiene). */
  action: ActionRef;
  service: ConsentService;
  deps?: ActionDeps;
}

/**
 * Server Action self-service: el titular autenticado cambia SU PROPIO
 * consentimiento. `subjectId` nunca viene del cliente — siempre es
 * `subject.id` real resuelto por `getCurrentUser()` en `authedAction()` —
 * así un caller no puede, ni intentando inyectar un campo extra (el schema
 * es `.strict()`), cambiar el consentimiento de otra persona a través de
 * este endpoint.
 */
export function createSelfConsentAction(config: SelfConsentActionConfig) {
  const schema = strictObject({
    purpose: purposeSchema,
    channel: channelSchema,
    status: statusSchema,
    policyVersion: policyVersionSchema,
  });

  const action = authedAction<z.infer<typeof schema>, undefined, ConsentRecord>(
    {
      action: config.action,
      schema,
      auditMetadata: () => ({ viaConsentAction: "self" }),
      handler: async (input, _resource, subject: Subject) =>
        config.service.setConsent({
          subjectId: subject.id,
          purpose: input.purpose,
          channel: input.channel,
          status: input.status,
          source: "self_service",
          policyVersion: input.policyVersion,
          actorId: subject.id,
        }),
    },
    config.deps ?? {}
  );

  return (raw: unknown) => action(raw);
}

export interface AdminConsentActionConfig {
  /** Debe ser un permiso ADMINISTRATIVO separado del self-service (ej.
   * "consent:admin:set") — nunca reutilizar el mismo `ActionRef` que
   * `createSelfConsentAction`, o cualquier usuario común terminaría
   * pudiendo cambiar el consentimiento de terceros. */
  action: ActionRef;
  service: ConsentService;
  requireMfa?: boolean;
  deps?: ActionDeps;
}

/**
 * Server Action administrativa: un operador con permiso elevado cambia el
 * consentimiento de un titular arbitrario (`subjectId` explícito en el
 * input) — ej. soporte procesando una baja pedida por teléfono.
 * `requireMfa` por defecto `true`: cambiar el consentimiento de otra persona
 * en su nombre es una acción sensible que amerita re-autenticación fresca
 * (ver README §"Decisiones y supuestos").
 */
export function createAdminConsentAction(config: AdminConsentActionConfig) {
  const schema = strictObject({
    subjectId: z.uuid({ message: "Identificador de titular inválido." }),
    purpose: purposeSchema,
    channel: channelSchema,
    status: statusSchema,
    policyVersion: policyVersionSchema,
  });

  const action = authedAction<z.infer<typeof schema>, undefined, ConsentRecord>(
    {
      action: config.action,
      schema,
      requireMfa: config.requireMfa ?? true,
      auditMetadata: (input) => ({ viaConsentAction: "admin", targetSubjectId: input.subjectId }),
      handler: async (input, _resource, subject: Subject) =>
        config.service.setConsent({
          subjectId: input.subjectId,
          purpose: input.purpose,
          channel: input.channel,
          status: input.status,
          source: "admin",
          policyVersion: input.policyVersion,
          actorId: subject.id,
        }),
    },
    config.deps ?? {}
  );

  return (raw: unknown) => action(raw);
}
