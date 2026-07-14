import type {
  DuplicateGroup,
  FieldWeights,
  MatchCandidatePair,
  NormalizedContact,
  TenantId,
} from "../types.js";
import { assertSameTenant } from "./tenant-guard.js";

/**
 * Pesos por defecto para `scoreCandidatePair()`. El identificador fiscal
 * (CUIT/RUC/NIF) pesa más que cualquier otra señal porque, a diferencia de
 * nombre/empresa, es (cuando está bien cargado) un identificador legal único
 * por entidad — una coincidencia ahí casi nunca es casualidad. Suman 1.
 */
export const DEFAULT_FIELD_WEIGHTS: FieldWeights = {
  taxId: 0.4,
  email: 0.25,
  phone: 0.15,
  name: 0.15,
  company: 0.05,
};

/** Umbral por defecto a partir del cual un par se considera candidato a
 * revisión manual (no a auto-merge, ver README decisión 5). Elegido
 * conservador (alto) a propósito: es preferible un falso negativo (un
 * duplicado real que no se sugiere) que un falso positivo (sugerir fusionar
 * dos contactos que en realidad son personas distintas) — el costo humano
 * de revisar una sugerencia de más es bajo comparado con el de una fusión
 * incorrecta de datos de clientes reales. */
export const DEFAULT_REVIEW_THRESHOLD = 0.82;

/**
 * STUB — diseño fijado (pesos, umbral, guard de tenant), sin cuerpo de
 * scoring real. Nótese que `assertSameTenant()` SÍ se ejecuta de verdad como
 * primera línea, aunque el resto de la función sea un stub: el requisito de
 * "nunca cruzar tenants" no puede quedar pendiente de implementación ni
 * siquiera en un esqueleto (ver README, decisión 1).
 *
 * Algoritmo previsto una vez implementado:
 * 1. Para cada campo con señal en AMBOS contactos (nunca comparar contra
 *    `null`/vacío: eso no es "no coincide", es "no aporta información" —
 *    ver `FieldSimilarityBreakdown`), calcular similitud:
 *    - `taxId`: igualdad exacta tras normalizar (1 o 0, no hay "casi igual"
 *      razonable para un identificador fiscal).
 *    - `email`: igualdad exacta tras normalizar por defecto; opcionalmente
 *      Jaro-Winkler sobre el local-part si el proyecto configura tolerancia
 *      a typos (fuera de este esqueleto, ver README decisión 4).
 *    - `phone`: igualdad exacta tras normalizar, o comparación por sufijo
 *      (últimos N dígitos) si los prefijos de país difieren en formato.
 *    - `name`/`company`: `jaroWinklerSimilarity()` de `core/similarity.ts`.
 * 2. Score final = suma ponderada (`weights`) de las similitudes de los
 *    campos CON señal en ambos lados, RENORMALIZANDO los pesos sobre los
 *    campos disponibles (si faltan campos, no se penaliza como si fueran
 *    "0 de similitud" — un contacto sin teléfono cargado no debe bajar su
 *    score solo por eso).
 */
export function scoreCandidatePair(
  contactA: NormalizedContact,
  contactB: NormalizedContact,
  _weights: FieldWeights = DEFAULT_FIELD_WEIGHTS
): MatchCandidatePair {
  assertSameTenant(contactA, contactB, "scoreCandidatePair");

  throw new Error(
    "scoreCandidatePair() no implementado más allá del guard de tenant — " +
      "ver algoritmo de scoring documentado en core/matching.ts."
  );
}

/**
 * STUB — orquesta blocking (`core/blocking.ts`) + `scoreCandidatePair()`
 * sobre TODOS los contactos de un ÚNICO tenant. Recibe `tenantId` explícito
 * (no inferido) y debe validar con `assertAllSameTenant()` (de
 * `core/tenant-guard.ts`) como primera línea, antes de tocar blocking.
 *
 * Algoritmo previsto:
 * 1. `groupByBlockingKey(tenantId, contacts)`.
 * 2. Para cada bucket, generar todos los pares únicos dentro del bucket
 *    (nunca entre buckets de tenants distintos — no debería ser posible
 *    dado que `groupByBlockingKey` ya prefija por tenant, pero
 *    `scoreCandidatePair()` igual re-valida).
 * 3. Deduplicar pares que aparecen en más de un bucket (un contacto puede
 *    matchear por email Y por teléfono).
 * 4. Filtrar por `reviewThreshold` (default `DEFAULT_REVIEW_THRESHOLD`).
 * 5. Devolver la lista de `MatchCandidatePair` resultante, sin clusterizar
 *    todavía (eso es `clusterCandidatesIntoGroups()`).
 */
export function findDuplicateCandidates(
  _tenantId: TenantId,
  _contacts: NormalizedContact[],
  _reviewThreshold: number = DEFAULT_REVIEW_THRESHOLD
): MatchCandidatePair[] {
  throw new Error(
    "findDuplicateCandidates() no implementado — ver algoritmo documentado en core/matching.ts."
  );
}

/**
 * STUB — arma `DuplicateGroup`s a partir de una lista de
 * `MatchCandidatePair` tratando cada par como una arista de un grafo no
 * dirigido y calculando sus componentes conexas (union-find/DSU es el
 * algoritmo estándar para esto, `O(n α(n))`). Dos contactos terminan en el
 * mismo grupo si hay una CADENA de pares por encima del umbral que los
 * conecta, no necesariamente un par directo entre ellos (A-B y B-C por
 * encima del umbral agrupan A-B-C aunque A-C nunca se haya comparado
 * directo, ej. porque cayeron en buckets de blocking distintos).
 *
 * `suggestedSurvivorId` previsto: el contacto con `updatedAt` más reciente
 * dentro del grupo, como default razonable (ver README, decisión 5) — un
 * proyecto puede sobreescribir este criterio antes de llamar `planMerge()`.
 */
export function clusterCandidatesIntoGroups(
  _tenantId: TenantId,
  _candidates: MatchCandidatePair[]
): DuplicateGroup[] {
  throw new Error(
    "clusterCandidatesIntoGroups() no implementado — ver algoritmo documentado en core/matching.ts."
  );
}
