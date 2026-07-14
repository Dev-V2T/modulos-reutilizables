/**
 * Subpath `@modulos/business-rules/examples`: configuraciones de ejemplo,
 * NO parte del motor. Se exponen por separado (igual que
 * `@modulos/security-core/testing`) para que nunca terminen arrastradas
 * por accidente en un import del entry point raíz de un proyecto real.
 */
export {
  leadDeVentaDefinition,
  type LeadResource,
  type LeadState,
  type LeadTransitionContext,
} from "./lead-de-venta.js";

export {
  documentoCumplimientoDefinition,
  type DocumentoResource,
  type DocumentoState,
  type DocumentoTransitionContext,
} from "./documento-cumplimiento.js";
