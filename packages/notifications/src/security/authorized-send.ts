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

import type { NotificationService } from "../core/notification-service.js";
import type { Destinatario, EnviarOutput } from "../types.js";
import type { NotificationErrorCode } from "../result.js";

/**
 * Mapea el código de error propio de `notifications` (`NotificationErrorCode`,
 * ver `src/result.ts`) al `ErrorCode` REAL y cerrado de `@modulos/security-core`
 * — el único vocabulario de error permitido a través del borde de una Server
 * Action. Es el único lugar del paquete donde se hace esta traducción (ver
 * README §"Decisiones y supuestos"): el núcleo (`createNotificationService`)
 * usa su propio `Result`/código de error más rico y específico de dominio;
 * ESTE wrapper, que sí cruza a un cliente vía `authedAction()`, lo reduce al
 * vocabulario compartido de `security-core`.
 */
function toSecurityCoreErrorCode(code: NotificationErrorCode): ErrorCode {
  switch (code) {
    case "VALIDATION_ERROR":
      return "VALIDATION_ERROR";
    case "TEMPLATE_NOT_FOUND":
      return "NOT_FOUND";
    case "RATE_LIMITED":
      return "RATE_LIMITED";
    case "ADAPTER_NOT_FOUND":
    case "ALL_CHANNELS_FAILED":
    case "INTERNAL_ERROR":
      return "INTERNAL_ERROR";
    default: {
      const _exhaustive: never = code;
      return _exhaustive;
    }
  }
}

export interface AuthorizedSendConfig<TDatos> {
  /** `ActionRef` de `security-core`, ej. `"notification:send"` o
   * `"factura.recibo:reenviar"` — debe coincidir con lo que el Custom Access
   * Token Hook de Supabase pone en `subject.permissions`. */
  action: ActionRef;
  /** Id de la plantilla PRINCIPAL a enviar. Fija en el servidor — nunca la
   * elige el cliente, para que un caller no pueda forzar el envío de una
   * plantilla arbitraria vía este endpoint. */
  plantillaId: string;
  /** Cadena de fallback, igual de fija en servidor que `plantillaId`. */
  fallback?: string[];
  /** Schema `.strict()` de `datos` (responsabilidad del módulo consumidor,
   * igual que `schemas.create` en `@modulos/crud-kit`). */
  datosSchema: ZodType<TDatos>;
  /** Schema `.strict()` del destinatario permitido para ESTE endpoint —
   * normalmente algo mucho más acotado que el `Destinatario` completo (ej.
   * solo `{ email }`, sin dejar que el cliente mande `pushToken` ajeno). */
  destinatarioSchema: ZodType<Destinatario>;
  /** Instancia ya construida con `createNotificationService` (adapters,
   * auditSink, idempotencia, retry — todo eso es responsabilidad de quien
   * arma el servicio, no de este wrapper). */
  service: NotificationService;
  /** Actor de auditoría: por defecto, `subject.id` del usuario autenticado
   * que dispara la Server Action (a diferencia del default `"system"` de
   * `enviar()` a secas, acá SÍ hay un `Subject` real disponible). */
  auditActorId?: (subject: Subject) => string;
  deps?: ActionDeps;
}

/**
 * Envuelve `NotificationService.enviar()` como una Server Action autorizada
 * de `security-core`: Origin check -> getUser() -> Zod `.strict()` -> `can()`
 * -> handler -> auditoría no-bloqueante -> `Result<T>` de `security-core`.
 * Usar esto (en vez de llamar a `service.enviar()` directo desde una Server
 * Action escrita a mano) cuando el DISPARO del envío debe estar gateado por
 * autorización de usuario (ej. un botón "reenviar comprobante" en la UI de un
 * cliente) — no para el caso común de notificaciones transaccionales
 * disparadas por lógica de servidor/colas, que llaman a `service.enviar()`
 * directamente sin pasar por acá.
 */
export function createAuthorizedSendAction<TDatos>(config: AuthorizedSendConfig<TDatos>) {
  const rawSchema = z.strictObject({
    destinatario: config.destinatarioSchema,
    datos: config.datosSchema,
  });

  type RawInput = z.infer<typeof rawSchema>;

  const action = authedAction<RawInput, undefined, EnviarOutput>(
    {
      action: config.action,
      schema: rawSchema,
      auditMetadata: () => ({
        plantillaId: config.plantillaId,
        viaAuthorizedSendAction: true,
      }),
      handler: async (input, _resource, subject) => {
        const resultado = await config.service.enviar(config.plantillaId, input.destinatario, input.datos, {
          fallback: config.fallback,
          actorId: config.auditActorId ? config.auditActorId(subject) : subject.id,
        });

        if (!resultado.ok) {
          throw new AppError(
            toSecurityCoreErrorCode(resultado.error.code),
            resultado.error.message,
            resultado.error.fieldErrors
          );
        }

        return resultado.data;
      },
    },
    config.deps ?? {}
  );

  return (raw: unknown) => action(raw);
}
