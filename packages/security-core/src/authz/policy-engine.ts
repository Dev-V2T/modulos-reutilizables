import type { ActionRef, PolicyContext, Subject } from "./types.js";
import { getPolicy } from "./registry.js";

/**
 * Puerta de autorización de dos pasos, deny-by-default:
 *
 * 1. RBAC grueso y barato: el subject debe tener el permiso asociado a la
 *    acción en `subject.permissions` (poblado desde el Custom Access Token
 *    Hook de Supabase). Sin este permiso, deny inmediato sin evaluar
 *    ninguna PolicyFn — evita hacer trabajo (posiblemente de red/DB) para
 *    un caso que ya es "no".
 * 2. Si hay una PolicyFn registrada para la acción, se evalúa como segundo
 *    filtro de grano fino (ABAC/ReBAC). Si no hay ninguna registrada, el
 *    paso 1 alcanza (RBAC puro para esa acción).
 *
 * Cualquier ambigüedad (permiso ausente, policy que lanza) se resuelve como
 * "no": este motor nunca debe fallar abierto.
 */
export async function can<R = unknown>(
  subject: Subject,
  action: ActionRef,
  resource: R,
  ctx: PolicyContext = { now: new Date() }
): Promise<boolean> {
  if (!subject.permissions.includes(action)) {
    return false;
  }

  const policy = getPolicy<R>(action);
  if (!policy) {
    return true;
  }

  return await policy(subject, action, resource, ctx);
}
