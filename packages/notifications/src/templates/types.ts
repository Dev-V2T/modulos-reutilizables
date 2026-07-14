import type { ZodType } from "zod";
import type { Channel } from "../types.js";

export interface RenderContext {
  locale?: string;
}

/** Forma esperada por `ResendEmailAdapter` (y, en general, por cualquier
 * adapter de canal "email"). */
export interface RenderedEmail {
  subject: string;
  html: string;
  text?: string;
}

/** Forma sugerida para un futuro adapter de SMS (ej. Twilio). */
export interface RenderedSms {
  text: string;
}

/** Forma sugerida para un futuro adapter de push (ej. FCM/APNs/Expo). */
export interface RenderedPush {
  title: string;
  body: string;
  data?: Record<string, unknown>;
}

/**
 * Unión abierta a propósito (índice de firma adicional): agregar un canal
 * nuevo con una forma de contenido propia no requiere tocar este tipo, solo
 * que el adapter de ese canal y el `render()` de la plantilla se pongan de
 * acuerdo en la forma — el core nunca inspecciona el contenido, solo lo pasa
 * de `render()` a `adapter.send()`.
 */
export type RenderedContent =
  | RenderedEmail
  | RenderedSms
  | RenderedPush
  | Record<string, unknown>;

/**
 * Definición de una plantilla. `schema` es la validación Zod `.strict()` (a
 * cargo del módulo que la define, igual que `schemas.create` en
 * `@modulos/crud-kit`) de los `datos` de negocio que recibe `render()`.
 */
export interface TemplateDefinition<TData = unknown> {
  id: string;
  channel: Channel;
  schema: ZodType<TData>;
  render: (data: TData, ctx: RenderContext) => RenderedContent;
}
