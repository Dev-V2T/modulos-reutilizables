import type { AuditEntry, AuditSink } from "@modulos/security-core/audit";

import type { NotificationAdapter } from "../adapters/types.js";
import { NotificationSendError } from "../adapters/types.js";
import { getTemplate } from "../templates/registry.js";
import type { RenderedContent } from "../templates/types.js";
import type { Channel, Destinatario, EnviarOpts, EnviarOutput } from "../types.js";
import { ok, err, type Result, type NotificationErrorCode, type ChannelAttempt } from "../result.js";
import { withRetry, type RetryOptions, type RetryDeps } from "./retry.js";
import {
  createInMemoryIdempotencyStore,
  buildDefaultIdempotencyKey,
  type IdempotencyStore,
} from "./idempotency.js";
import { buildAuditMetadata } from "../audit/audit-metadata.js";

const DEFAULT_TTL_IDEMPOTENCIA_MS = 24 * 60 * 60 * 1000; // 24h — ver types.ts (EnviarOpts.ttlIdempotenciaMs)

export interface NotificationServiceConfig {
  /** Un adapter por canal. Falla en construcción si hay dos para el mismo canal. */
  adapters: NotificationAdapter[];
  /**
   * Sink de auditoría — el contrato REAL de `@modulos/security-core`
   * (`AuditSink`), no una reimplementación paralela. NO es opcional: TODO
   * `enviar()` (éxito o fallo) audita exactamente una vez, igual que
   * `authedAction()` audita toda invocación en `security-core`. El módulo
   * consumidor decide la implementación concreta: `createSupabaseAuditSink()`
   * de `@modulos/security-core/audit` en producción, o
   * `createInMemoryAuditSink()` de `@modulos/security-core/testing` en tests.
   */
  auditSink: AuditSink;
  /** Default: `createInMemoryIdempotencyStore()` — ver README, limitaciones conocidas. */
  idempotencyStore?: IdempotencyStore;
  retry?: RetryOptions;
  retryDeps?: RetryDeps;
  /** Costura de reloj para tests deterministas. */
  now?: () => Date;
}

export interface NotificationService {
  /**
   * `enviar(plantilla, destinatario, datos)`: la interfaz pedida por el
   * diseño. `plantillaId` referencia una plantilla ya registrada con
   * `registerTemplate()`. Devuelve `Result<EnviarOutput>` (nunca lanza por
   * fallas rutinarias de envío — sólo por errores de programación como
   * `datos` que ni siquiera es un objeto donde se esperaba uno, que Zod ya
   * captura como `VALIDATION_ERROR` dentro del Result).
   */
  enviar(
    plantillaId: string,
    destinatario: Destinatario,
    datos: unknown,
    opts?: EnviarOpts
  ): Promise<Result<EnviarOutput>>;
}

type IntentoResultado =
  | { ok: true; output: EnviarOutput }
  | { ok: false; code: NotificationErrorCode; message: string; canal: Channel };

export function createNotificationService(config: NotificationServiceConfig): NotificationService {
  if (!config.adapters || config.adapters.length === 0) {
    throw new Error("[notifications] createNotificationService requiere al menos un adapter.");
  }

  const adaptersByChannel = new Map<Channel, NotificationAdapter>();
  for (const adapter of config.adapters) {
    if (adaptersByChannel.has(adapter.channel)) {
      throw new Error(`[notifications] Ya hay un adapter registrado para el canal "${adapter.channel}".`);
    }
    adaptersByChannel.set(adapter.channel, adapter);
  }

  const now = config.now ?? (() => new Date());
  const idempotencyStore = config.idempotencyStore ?? createInMemoryIdempotencyStore(now);

  async function intentarUnaPlantilla(
    plantillaId: string,
    destinatario: Destinatario,
    datos: unknown,
    opts: EnviarOpts
  ): Promise<IntentoResultado> {
    const template = getTemplate(plantillaId);
    if (!template) {
      return {
        ok: false,
        code: "TEMPLATE_NOT_FOUND",
        message: `No hay ninguna plantilla registrada con id "${plantillaId}".`,
        canal: "desconocido",
      };
    }

    const adapter = adaptersByChannel.get(template.channel);
    if (!adapter) {
      return {
        ok: false,
        code: "ADAPTER_NOT_FOUND",
        message: `No hay ningún adapter registrado para el canal "${template.channel}" (plantilla "${plantillaId}").`,
        canal: template.channel,
      };
    }

    const parsed = template.schema.safeParse(datos);
    if (!parsed.success) {
      return {
        ok: false,
        code: "VALIDATION_ERROR",
        message: `Los datos para la plantilla "${plantillaId}" no son válidos.`,
        canal: template.channel,
      };
    }

    const content: RenderedContent = template.render(parsed.data, {
      locale: opts.locale ?? destinatario.locale,
    });

    const baseKey =
      opts.idempotencyKey ?? buildDefaultIdempotencyKey({ plantillaId, destinatario, datos: parsed.data });
    // Se agrega SIEMPRE el id de la plantilla como sufijo: si `opts.idempotencyKey`
    // es explícita y se comparte entre el intento principal y sus fallbacks, cada
    // paso de la cadena igual obtiene una key distinta (canales distintos no deben
    // deduplicarse entre sí).
    const idempotencyKey = `${baseKey}:${plantillaId}`;
    const ttl = opts.ttlIdempotenciaMs ?? DEFAULT_TTL_IDEMPOTENCIA_MS;

    const existing = await idempotencyStore.get(idempotencyKey);
    if (existing) {
      return {
        ok: true,
        output: {
          plantillaId,
          canal: template.channel,
          estado: "deduplicado",
          proveedorId: existing.proveedorId,
          intentos: 0,
          huboFallback: false,
        },
      };
    }

    let attemptsUsed = 0;
    try {
      const sendResult = await withRetry(
        async (attempt) => {
          attemptsUsed = attempt;
          return adapter.send({ destinatario, content, idempotencyKey, metadata: opts.metadata });
        },
        (error) => error instanceof NotificationSendError && error.retryable,
        config.retry,
        config.retryDeps
      );

      const estado = sendResult.status === "queued" ? "en_cola" : "enviado";
      await idempotencyStore.put(
        idempotencyKey,
        { estado, proveedorId: sendResult.providerId, ocurridoEn: now().toISOString() },
        ttl
      );

      return {
        ok: true,
        output: {
          plantillaId,
          canal: template.channel,
          estado,
          proveedorId: sendResult.providerId,
          intentos: attemptsUsed,
          huboFallback: false,
        },
      };
    } catch (error) {
      const retryable = error instanceof NotificationSendError && error.retryable;
      const message =
        error instanceof Error
          ? error.message
          : `Fallo desconocido enviando la plantilla "${plantillaId}".`;
      return {
        ok: false,
        code: retryable ? "RATE_LIMITED" : "INTERNAL_ERROR",
        message,
        canal: template.channel,
      };
    }
  }

  async function auditar(actorId: string, metadata: Record<string, unknown>): Promise<void> {
    const entry: AuditEntry = {
      actorId,
      action: "notification.send",
      occurredAt: now().toISOString(),
      metadata,
    };
    try {
      // Auditoría no-bloqueante en el sentido de "nunca tumba el resultado de
      // negocio ya resuelto" — pero SÍ se espera (`await`) antes de retornar,
      // a diferencia de `authedAction()` que la dispara fire-and-forget. Acá
      // se prefiere esperarla porque `enviar()` no vive detrás de un límite de
      // latencia de request-response tan estricto como una Server Action de
      // UI (normalmente corre en un worker/cola) y priorizamos no perder
      // entradas de auditoría por un proceso que termina apenas después.
      await config.auditSink(entry);
    } catch (auditError) {
      // eslint-disable-next-line no-console
      console.error("[notifications] el auditSink falló; el resultado del envío no se ve afectado.", auditError);
    }
  }

  async function enviar(
    plantillaId: string,
    destinatario: Destinatario,
    datos: unknown,
    opts: EnviarOpts = {}
  ): Promise<Result<EnviarOutput>> {
    const cadena = [plantillaId, ...(opts.fallback ?? [])];
    const intentos: ChannelAttempt[] = [];
    let ultimoCanal: Channel = "desconocido";

    for (let i = 0; i < cadena.length; i++) {
      const idPlantilla = cadena[i] as string; // seguro: i < cadena.length
      const resultado = await intentarUnaPlantilla(idPlantilla, destinatario, datos, opts);

      if (resultado.ok) {
        const output: EnviarOutput = { ...resultado.output, huboFallback: i > 0 };
        await auditar(
          opts.actorId ?? "system",
          buildAuditMetadata({
            plantillaId: output.plantillaId,
            canal: output.canal,
            estado: output.estado,
            proveedorId: output.proveedorId,
            intentos: output.intentos,
            huboFallback: output.huboFallback,
            cadenaIntentada: cadena.slice(0, i + 1),
            exito: true,
            destinatario,
            metadataExtra: opts.metadata,
          })
        );
        return ok(output);
      }

      ultimoCanal = resultado.canal;
      intentos.push({
        plantillaId: idPlantilla,
        canal: resultado.canal,
        code: resultado.code,
        message: resultado.message,
      });
    }

    await auditar(
      opts.actorId ?? "system",
      buildAuditMetadata({
        plantillaId,
        canal: ultimoCanal,
        estado: "fallido",
        intentos: 0,
        huboFallback: cadena.length > 1,
        cadenaIntentada: cadena,
        exito: false,
        destinatario,
        metadataExtra: opts.metadata,
      })
    );

    if (intentos.length === 1) {
      const unico = intentos[0] as ChannelAttempt; // seguro: length === 1
      return err(unico.code, unico.message, { intentos });
    }

    return err(
      "ALL_CHANNELS_FAILED",
      `Se agotaron todos los canales de la cadena (${cadena.join(" -> ")}) sin poder enviar la notificación.`,
      { intentos }
    );
  }

  return { enviar };
}
