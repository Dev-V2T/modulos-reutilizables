import type { DocumentExpirationStatus, IsoDateTime } from "../types.js";

/** Ventana por defecto (en días) para considerar un documento
 * "expiring_soon" si no se especifica una propia. Ver README, decisión 6:
 * es independiente de `renewalOffsetsDays` (esa lista dispara ALERTAS
 * puntuales; esta ventana solo afecta el estado DERIVADO que se muestra en
 * UI, ej. un badge amarillo). */
export const DEFAULT_EXPIRING_SOON_WINDOW_DAYS = 30;

/**
 * Pura, implementada: deriva el estado de vencimiento de un documento en el
 * instante `now`, SIN tocar ni leer `Document.status` (ese campo es
 * responsabilidad de quien orquesta `autoArchiveOnExpiry` — ver
 * `core/document-service.ts`). Separada del resto del servicio para poder
 * testearla sin ningún store/mock, y para reusarla tanto en UI (badge de
 * vencimiento) como en el job externo que decide si archivar.
 *
 * Trata `expiresAt` `null` y `undefined` como equivalentes ("sin
 * vencimiento") — ver comentario en `types.ts`.
 */
export function computeDocumentExpirationStatus(
  expiresAt: IsoDateTime | null | undefined,
  now: Date,
  expiringSoonWindowDays: number = DEFAULT_EXPIRING_SOON_WINDOW_DAYS
): DocumentExpirationStatus {
  if (expiresAt === null || expiresAt === undefined) {
    return "no_expiration";
  }

  const expiryMs = new Date(expiresAt).getTime();
  const nowMs = now.getTime();

  if (expiryMs <= nowMs) {
    return "expired";
  }

  const windowMs = expiringSoonWindowDays * 24 * 60 * 60 * 1000;
  if (expiryMs - nowMs <= windowMs) {
    return "expiring_soon";
  }

  return "active";
}
