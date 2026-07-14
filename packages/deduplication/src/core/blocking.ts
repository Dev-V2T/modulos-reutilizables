import type { NormalizedContact, TenantId } from "../types.js";

/**
 * STUB — diseño fijado, algoritmo documentado, sin cuerpo real. Ver README
 * §"Decisiones y supuestos" (decisión 1 y 6) para el porqué de dejarlo así.
 *
 * "Blocking" es la técnica estándar de record linkage para evitar comparar
 * TODOS los pares de contactos entre sí (`O(n²)`, inviable para una cartera
 * de miles de contactos): en vez de eso, se agrupan primero los contactos en
 * "buckets" baratos de calcular (una blocking key) y solo se comparan en
 * detalle los contactos que caen en el MISMO bucket. Ver README
 * §"Investigación previa", punto 1 (CBLOCK / técnicas modulares de blocking +
 * matching de precisión en una segunda etapa).
 *
 * REGLA DE ORO DE ESTE PAQUETE (no negociable, ver decisión 1): toda
 * blocking key DEBE incluir `tenantId` como prefijo. Esto es deliberadamente
 * redundante con que el caller ya debería haber particionado por tenant
 * (`partitionByTenant()` en `core/tenant-guard.ts`) — es defensa en
 * profundidad: aunque alguien invoque `buildBlockingKeys()` con un array que
 * mezcla tenants por error, dos contactos de tenants distintos NUNCA caerán
 * en el mismo bucket, porque el prefijo de tenant ya los separa antes de que
 * cualquier heurística de nombre/teléfono/email entre en juego.
 */
export interface BlockingKeyOptions {
  /** Cuántos dígitos finales del teléfono usar como parte de la key
   * (default previsto: 8 — suficiente para agrupar sin colisionar demasiado
   * dentro de una cartera de tamaño mediano). */
  phoneSuffixLength?: number;
}

/**
 * Devuelve las blocking keys de un contacto normalizado. Un mismo contacto
 * puede generar MÁS DE UNA key (ej. una por email exacto + una por
 * teléfono + una por combinación nombre/empresa) para no perder matches que
 * solo comparten una de esas señales — el candidato pairing (`matching.ts`)
 * deduplica pares repetidos entre buckets antes de scorear.
 *
 * Algoritmo previsto:
 * 1. Si `normalizedEmails` no está vacío: una key por cada email exacto,
 *    forma `${tenantId}::email::${email}`.
 * 2. Si `normalizedPhones` no está vacío: una key por los últimos
 *    `phoneSuffixLength` dígitos de cada teléfono, forma
 *    `${tenantId}::phone::${suffix}`.
 * 3. Si `normalizedTaxId` está presente: `${tenantId}::taxid::${taxId}`
 *    (señal casi determinística — dos contactos con el mismo CUIT/RUC
 *    normalizado casi seguro son la misma entidad).
 * 4. Fallback por nombre: primeros 4 caracteres de `normalizedName` +
 *    primeros 4 de `normalizedCompany` (si existe), forma
 *    `${tenantId}::name::${prefix}`. Este bucket es intencionalmente más
 *    ruidoso (más falsos positivos en el blocking, resueltos después por
 *    `scoreCandidatePair()`) — existe para no depender solo de que el
 *    contacto tenga email/teléfono/CUIT cargado.
 */
export function buildBlockingKeys(
  _contact: NormalizedContact,
  _options: BlockingKeyOptions = {}
): string[] {
  throw new Error(
    "buildBlockingKeys() no implementado — ver comentario de diseño en core/blocking.ts."
  );
}

/**
 * Agrupa una lista de contactos normalizados de un ÚNICO tenant por blocking
 * key. Recibe `tenantId` explícito (no lo infiere del primer elemento) y
 * valida con `assertAllSameTenant()` como primera línea prevista — llamar
 * esta función con contactos de más de un tenant debe fallar ruidosamente,
 * nunca silenciarse.
 *
 * Algoritmo previsto: para cada contacto, calcular `buildBlockingKeys()` y
 * agregarlo a un `Map<string, NormalizedContact[]>` por cada key que genere
 * (un contacto puede terminar en más de un bucket). Devuelve el `Map`
 * completo — es responsabilidad de `matching.ts` iterarlo y generar pares
 * únicos dentro de cada bucket.
 */
export function groupByBlockingKey(
  _tenantId: TenantId,
  _contacts: NormalizedContact[],
  _options: BlockingKeyOptions = {}
): Map<string, NormalizedContact[]> {
  throw new Error(
    "groupByBlockingKey() no implementado — ver comentario de diseño en core/blocking.ts."
  );
}
