/**
 * `Result<T>` propio del paquete — deliberadamente NO reexporta `Result`/`ok`/`err`
 * de `@modulos/security-core`. Ver README §"Decisiones y supuestos" (núcleo
 * agnóstico de Next): importar el `Result`/`err` REAL de `security-core` obligaría
 * a resolver `@modulos/security-core/actions`, cuyo barrel único (`splitting:
 * false`) arrastra `action-wrapper.ts` y, con él, `next/headers`/`next/navigation`
 * a nivel de módulo — incluso para quien solo quiere el tipo `Result`. Eso rompe el
 * objetivo explícito de que el núcleo de `enviar()` corra también fuera de una app
 * Next.js (worker de cola, cron, script standalone).
 *
 * La forma es intencionalmente idéntica a la de `security-core` (mismo shape
 * `{ok:true,data} | {ok:false,error:{code,message,fieldErrors?}}`) para que
 * cualquiera familiarizado con ese paquete reconozca el patrón de inmediato. El
 * único lugar donde de verdad cruzamos al `Result`/`ErrorCode` REAL de
 * `security-core` es `src/security/authorized-send.ts` — el wrapper opcional que
 * expone `enviar()` como Server Action autorizada, que de todos modos ya requiere
 * `next` (vía `authedAction`), así que ahí no hay nada que perder evitando.
 */

export type NotificationErrorCode =
  | "VALIDATION_ERROR"
  | "TEMPLATE_NOT_FOUND"
  | "ADAPTER_NOT_FOUND"
  | "RATE_LIMITED"
  | "ALL_CHANNELS_FAILED"
  | "INTERNAL_ERROR";

export interface ChannelAttempt {
  plantillaId: string;
  canal: string;
  code: NotificationErrorCode;
  message: string;
}

export interface NotificationErrorShape {
  code: NotificationErrorCode;
  message: string;
  fieldErrors?: Record<string, string[]>;
  /** Detalle por paso de la cadena plantilla/canal principal + fallbacks intentados. */
  intentos?: ChannelAttempt[];
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: NotificationErrorShape };

export function ok<T>(data: T): Result<T> {
  return { ok: true, data };
}

export function err(
  code: NotificationErrorCode,
  message: string,
  extra?: { fieldErrors?: Record<string, string[]>; intentos?: ChannelAttempt[] }
): Result<never> {
  return {
    ok: false,
    error: { code, message, fieldErrors: extra?.fieldErrors, intentos: extra?.intentos },
  };
}

/** Type guard: filtra un array de Result<T> a solo los exitosos, con tipado correcto. */
export function isOk<T>(result: Result<T>): result is { ok: true; data: T } {
  return result.ok;
}
