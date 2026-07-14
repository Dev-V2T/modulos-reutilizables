/**
 * Barrel público del núcleo (Next-agnóstico). Ver `tsup.config.ts` y README
 * §"Decisiones y supuestos" para por qué `security/index.ts` (que SÍ requiere
 * Next) vive en un subpath separado y NUNCA se reexporta desde acá.
 */

// ---- Tipos base -----------------------------------------------------------
export type { Channel, Destinatario, EnviarOpts, EnviarOutput } from "./types.js";
export {
  ok,
  err,
  isOk,
  type Result,
  type NotificationErrorCode,
  type NotificationErrorShape,
  type ChannelAttempt,
} from "./result.js";

// ---- Plantillas ------------------------------------------------------------
export type {
  RenderContext,
  RenderedContent,
  RenderedEmail,
  RenderedSms,
  RenderedPush,
  TemplateDefinition,
} from "./templates/types.js";
export {
  registerTemplate,
  getTemplate,
  listTemplateIds,
  resetTemplateRegistry,
} from "./templates/registry.js";

// ---- Adapters ---------------------------------------------------------------
export {
  NotificationSendError,
  isRetryableHttpStatus,
  type NotificationAdapter,
  type AdapterSendInput,
  type AdapterSendResult,
} from "./adapters/types.js";
export { createResendEmailAdapter, type ResendEmailAdapterConfig } from "./adapters/resend-email-adapter.js";
export { createConsoleAdapter, type ConsoleAdapterConfig } from "./adapters/console-adapter.js";

// ---- Core: retry / idempotencia / servicio ---------------------------------
export { computeBackoffMs, withRetry, type RetryOptions, type RetryDeps } from "./core/retry.js";
export {
  createInMemoryIdempotencyStore,
  buildDefaultIdempotencyKey,
  stableStringify,
  type IdempotencyStore,
  type IdempotencyRecord,
} from "./core/idempotency.js";
export {
  createNotificationService,
  type NotificationService,
  type NotificationServiceConfig,
} from "./core/notification-service.js";

// ---- Auditoría --------------------------------------------------------------
export { buildAuditMetadata, maskEmail, maskPhone, type AuditableSendOutcome } from "./audit/audit-metadata.js";
