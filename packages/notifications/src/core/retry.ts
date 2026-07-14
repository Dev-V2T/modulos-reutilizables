export interface RetryOptions {
  /** Intentos totales (1 = sin reintentos). Default: 3. */
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  /** "Full jitter": el delay real es aleatorio en `[0, backoff exponencial]`,
   * en vez del backoff exacto — evita que reintentos de múltiples llamadas
   * concurrentes se agrupen (thundering herd). Default: true. */
  jitter?: boolean;
}

export interface RetryDeps {
  /** Costura para tests: por defecto, un `setTimeout` real. */
  delay?: (ms: number) => Promise<void>;
  /** Costura para tests deterministas del jitter. Default: `Math.random`. */
  random?: () => number;
}

interface ResolvedRetryOptions {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
  jitter: boolean;
}

const DEFAULT_RETRY_OPTIONS: ResolvedRetryOptions = {
  maxAttempts: 3,
  baseDelayMs: 200,
  maxDelayMs: 5000,
  jitter: true,
};

function resolveOptions(opts: RetryOptions = {}): ResolvedRetryOptions {
  return {
    maxAttempts: opts.maxAttempts ?? DEFAULT_RETRY_OPTIONS.maxAttempts,
    baseDelayMs: opts.baseDelayMs ?? DEFAULT_RETRY_OPTIONS.baseDelayMs,
    maxDelayMs: opts.maxDelayMs ?? DEFAULT_RETRY_OPTIONS.maxDelayMs,
    jitter: opts.jitter ?? DEFAULT_RETRY_OPTIONS.jitter,
  };
}

/**
 * Backoff exponencial puro (sin efectos secundarios, 100% testeable): para el
 * intento N (1-indexado), `min(maxDelayMs, baseDelayMs * 2^(N-1))`, con
 * "full jitter" opcional aplicado sobre ese techo.
 */
export function computeBackoffMs(
  attempt: number,
  opts: RetryOptions = {},
  random: () => number = Math.random
): number {
  const { baseDelayMs, maxDelayMs, jitter } = resolveOptions(opts);
  const ceiling = Math.min(maxDelayMs, baseDelayMs * 2 ** Math.max(0, attempt - 1));
  if (!jitter) return ceiling;
  return Math.floor(random() * ceiling);
}

/**
 * Ejecuta `fn` con reintentos. Solo reintenta si `isRetryable(error)` es
 * true Y todavía quedan intentos; en cualquier otro caso relanza el error
 * original tal cual (para que el caller pueda inspeccionar su tipo real, ej.
 * `NotificationSendError`).
 */
export async function withRetry<T>(
  fn: (attempt: number) => Promise<T>,
  isRetryable: (error: unknown) => boolean,
  opts: RetryOptions = {},
  deps: RetryDeps = {}
): Promise<T> {
  const { maxAttempts } = resolveOptions(opts);
  const delayFn = deps.delay ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const random = deps.random ?? Math.random;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn(attempt);
    } catch (error) {
      const isLastAttempt = attempt === maxAttempts;
      if (isLastAttempt || !isRetryable(error)) {
        throw error;
      }
      await delayFn(computeBackoffMs(attempt, opts, random));
    }
  }
  // Inalcanzable (el loop siempre retorna o lanza), pero TS necesita una salida.
  throw new Error("[notifications] withRetry: estado inalcanzable.");
}
