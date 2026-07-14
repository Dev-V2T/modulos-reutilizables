import "server-only";
import { headers as nextHeaders } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import type { ZodType } from "zod";
import { AppError, mapPostgresError, logServerError } from "./errors.js";
import { ok, err, type Result } from "./result.js";
import { can } from "../authz/policy-engine.js";
import type { ActionRef, Subject } from "../authz/types.js";
import { getCurrentUser as defaultGetCurrentUser, isFreshAAL2, AAL2_FRESHNESS_MS } from "../auth/session.js";
import type { AuditSink } from "../audit/types.js";
import { createSupabaseAuditSink } from "../audit/supabase-audit-sink.js";

export interface ActionDeps {
  /** Costura inyectable #1: por defecto, la implementación real de Supabase. */
  getCurrentUser?: () => Promise<Subject | null>;
  /** Costura inyectable #2: por defecto, el sink de auditoría de Supabase. */
  auditSink?: AuditSink;
}

export interface RateLimiterCtx {
  subject: Subject;
  action: ActionRef;
}

/**
 * `THandlerOutput` es lo que devuelve `handler()`; `TOutput` es lo que
 * efectivamente cruza el borde (post-`sanitize()`). Son dos type params
 * separados a propósito: `sanitize` existe justamente para *achicar* la
 * forma de la salida (quitar campos internos), y `(output: T) => T` no
 * puede expresar eso — forzaría a sanitize a devolver el mismo shape que
 * recibe. Por defecto (`TOutput = THandlerOutput`, sin `sanitize`), ambos
 * coinciden y no hay overhead para el caso común.
 */
export interface ActionConfig<TInput, TResource, THandlerOutput, TOutput = THandlerOutput> {
  action: ActionRef;
  schema: ZodType<TInput>;
  requireMfa?: boolean;
  /** Overridea AAL2_FRESHNESS_MS para esta acción puntual. */
  mfaFreshnessMs?: number;
  /**
   * Carga el recurso sobre el que opera la acción. Si se provee y devuelve
   * `undefined`, se interpreta como "recurso inexistente" y se corta con
   * NOT_FOUND antes de llegar a can()/handler().
   */
  loadResource?: (input: TInput, subject: Subject) => Promise<TResource | undefined>;
  handler: (input: TInput, resource: TResource, subject: Subject) => Promise<THandlerOutput>;
  /** Saneo de la salida antes de auditar/devolver (ej. quitar campos internos). */
  sanitize?: (output: THandlerOutput) => TOutput;
  /**
   * Punto de extensión de costo cero (documento de diseño §3.5): no-op si se
   * omite. El rate limiting real queda perimetral (Vercel Firewall /
   * límites nativos de Supabase Auth); esto es una costura para el día que
   * el borde empiece a comunicar señales hacia la acción.
   */
  rateLimiter?: (ctx: RateLimiterCtx) => Promise<boolean>;
  auditMetadata?: (input: TInput, output: TOutput, subject: Subject) => Record<string, unknown>;
}

let defaultAuditSinkInstance: AuditSink | undefined;
function getDefaultAuditSink(): AuditSink {
  if (!defaultAuditSinkInstance) {
    defaultAuditSinkInstance = createSupabaseAuditSink();
  }
  return defaultAuditSinkInstance;
}

/**
 * Verifica que el request se originó desde el mismo host que lo sirve
 * (defensa en profundidad anti-CSRF). Next.js ya hace esta verificación
 * nativamente para Server Actions, pero la doble verificación es barata y
 * está explícitamente recomendada post-CVE-2025-29927: no confiar en una
 * sola capa para checks críticos de seguridad.
 */
async function assertTrustedOrigin(): Promise<void> {
  const h = await nextHeaders();
  const origin = h.get("origin");
  const host = h.get("host");

  if (!host) {
    throw new AppError("ORIGIN_MISMATCH");
  }

  if (!origin) {
    // Algunos clientes same-origin (ej. navegación por formulario sin JS)
    // no envían Origin; Next.js ya exige a nivel nativo que coincidan para
    // Server Actions. No fallamos duro acá para no romper ese caso legítimo.
    return;
  }

  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new AppError("ORIGIN_MISMATCH");
  }

  if (originHost !== host) {
    throw new AppError("ORIGIN_MISMATCH");
  }
}

function toFieldErrors(issues: { path: (string | number)[]; message: string }[]): Record<string, string[]> {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of issues) {
    const key = issue.path.join(".") || "_root";
    (fieldErrors[key] ??= []).push(issue.message);
  }
  return fieldErrors;
}

/**
 * authedAction(): el wrapper único por el que debe pasar toda Server Action
 * sensible. Flujo de 9 pasos (documento de diseño §1):
 *   1. Origin check (defensa en profundidad, no reemplaza el nativo de Next)
 *   2. getUser() — nunca getSession()
 *   3. Validación Zod estricta
 *   4. loadResource (si corresponde)
 *   5. can() — autorización re-verificada en servidor
 *   6. AAL2 fresco (si la acción lo requiere)
 *   7. handler()
 *   8. sanitize() de la salida
 *   9. auditoría no-bloqueante + Result<T>
 *
 * `deps` permite inyectar getCurrentUser/auditSink para tests sin red ni
 * Supabase real (ver src/testing/fakes.ts); en producción, la app
 * consumidora normalmente no pasa `deps` y usa los defaults reales.
 */
export function authedAction<TInput, TResource, THandlerOutput, TOutput = THandlerOutput>(
  config: ActionConfig<TInput, TResource, THandlerOutput, TOutput>,
  deps: ActionDeps = {}
) {
  const getCurrentUser = deps.getCurrentUser ?? defaultGetCurrentUser;
  const auditSink = deps.auditSink ?? getDefaultAuditSink();

  return async (rawInput: unknown): Promise<Result<TOutput>> => {
    let subject: Subject | null = null;

    try {
      // 1. Origin
      await assertTrustedOrigin();

      // 2. Identidad
      subject = await getCurrentUser();
      if (!subject) {
        throw new AppError("UNAUTHENTICATED");
      }

      // Rate limiting: costura opcional, no-op si no se provee.
      if (config.rateLimiter) {
        const allowed = await config.rateLimiter({ subject, action: config.action });
        if (!allowed) {
          throw new AppError("RATE_LIMITED");
        }
      }

      // 3. Validación estricta
      const parsed = config.schema.safeParse(rawInput);
      if (!parsed.success) {
        throw new AppError("VALIDATION_ERROR", undefined, toFieldErrors(parsed.error.issues));
      }
      const input = parsed.data;

      // 4. Recurso (si la acción opera sobre uno existente)
      let resource: TResource;
      if (config.loadResource) {
        const loaded = await config.loadResource(input, subject);
        if (loaded === undefined) {
          throw new AppError("NOT_FOUND");
        }
        resource = loaded;
      } else {
        resource = undefined as unknown as TResource;
      }

      // 5. Autorización (re-verificada en servidor, independiente de cualquier
      // capa anterior — incluido el middleware, que NO es frontera de seguridad).
      const allowed = await can(subject, config.action, resource, { now: new Date() });
      if (!allowed) {
        throw new AppError("FORBIDDEN");
      }

      // 6. MFA step-up con ventana de frescura
      if (config.requireMfa) {
        const freshnessMs = config.mfaFreshnessMs ?? AAL2_FRESHNESS_MS;
        if (!isFreshAAL2(subject, freshnessMs)) {
          throw new AppError("MFA_REQUIRED");
        }
      }

      // 7. Handler
      const handlerOutput: THandlerOutput = await config.handler(input, resource, subject);

      // 8. Saneo de salida
      const output: TOutput = config.sanitize
        ? config.sanitize(handlerOutput)
        : (handlerOutput as unknown as TOutput);

      // 9. Auditoría no-bloqueante (nunca bloquea ni lanza hacia el caller)
      void auditSink({
        actorId: subject.id,
        action: config.action,
        occurredAt: new Date().toISOString(),
        metadata: config.auditMetadata ? config.auditMetadata(input, output, subject) : {},
      }).catch((auditError: unknown) => {
        logServerError("audit-sink", auditError);
      });

      return ok(output);
    } catch (e) {
      // Nunca capturar las excepciones de control de flujo de Next.js
      // (redirect()/notFound()): deben propagarse intactas al framework.
      unstable_rethrow(e);

      const appError = mapPostgresError(e);
      logServerError(config.action, e);

      // Auditoría de intentos denegados: también no-bloqueante, y solo si ya
      // conocemos al subject (no hay a quién atribuirle el intento si
      // getCurrentUser() ya falló con UNAUTHENTICATED).
      if (subject && (appError.code === "FORBIDDEN" || appError.code === "MFA_REQUIRED")) {
        const knownSubject = subject;
        void auditSink({
          actorId: knownSubject.id,
          action: config.action,
          occurredAt: new Date().toISOString(),
          metadata: { denied: true, code: appError.code },
        }).catch((auditError: unknown) => {
          logServerError("audit-sink", auditError);
        });
      }

      return err(appError.code, appError.message, appError.fieldErrors);
    }
  };
}
