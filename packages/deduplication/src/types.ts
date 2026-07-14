/**
 * Tipos centrales del dominio de deduplicación. Ver README §"Estructura de
 * datos" para el mapeo a tablas SQL de referencia (`sql/schema.sql`) y
 * §"Decisiones y supuestos" para el razonamiento detrás de cada elección.
 *
 * Principio transversal a TODO este archivo (ver README, decisión 1): el
 * aislamiento por tenant es de primer nivel, no un campo más. `tenantId`
 * aparece en cada tipo que representa un dato real (nunca se infiere, nunca
 * es opcional) precisamente para que sea imposible construir un
 * `MatchCandidatePair` o un `DuplicateGroup` sin declarar explícitamente de
 * qué tenant es cada contacto involucrado.
 */

/** ISO 8601 con offset u "Z". Alias solo por legibilidad, no un branded type
 * (mismo criterio que `IsoDateTime` en `@modulos/scheduling`). */
export type IsoDateTime = string;

/**
 * Identificador de tenant. Alias de `string`, NO un branded type: se evaluó
 * usar un branded type (`string & { __brand: "TenantId" }`) para que el
 * compilador impida mezclar un `TenantId` con un `string` suelto, pero se
 * descartó por el mismo motivo que `@modulos/scheduling` descarta un
 * branded type para fechas — obligaría a todo consumidor a castear en cada
 * borde de I/O (fila de Supabase, JWT claim, parámetro de URL), fricción que
 * no se paga sola. La garantía real de no-cruce de tenants no es de tipos:
 * es `assertSameTenant()` en runtime (`core/tenant-guard.ts`) + RLS en la
 * base de datos (`sql/rls-policies.sql`) — ver decisión 1.
 */
export type TenantId = string;

/**
 * Contacto/cliente tal como lo expone la app consumidora, en su forma
 * "cruda" (antes de normalizar). Este paquete es agnóstico del resto del
 * esquema de la app consumidora: no asume una tabla `contacts` propia, ni
 * conoce campos de negocio más allá de los necesarios para comparar
 * duplicados. Ver README, decisión 2, sobre por qué no se modela como una
 * tabla propia de este paquete.
 */
export interface Contact {
  id: string;
  tenantId: TenantId;
  /** Vendedor/asesor dueño de la cartera a la que pertenece este contacto.
   * Es la columna que determina si dos contactos son "del mismo vendedor" o
   * "de vendedores distintos" a efectos de `visibility/scope.ts`. */
  ownerUserId: string;
  fullName: string;
  emails?: string[];
  phones?: string[];
  /** Identificador fiscal (CUIT/CUIL/RUC/NIF, según país), si el proyecto lo
   * captura. Cuando está presente en ambos contactos y coincide tras
   * normalizar, es la señal de match más fuerte disponible (ver
   * `DEFAULT_FIELD_WEIGHTS` en `core/matching.ts`). */
  taxId?: string;
  company?: string;
  /** Metadata de negocio libre, nunca interpretada por este paquete. */
  metadata?: Record<string, unknown>;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

/**
 * Forma normalizada de un `Contact`, lista para comparar. Todo campo es el
 * resultado de pasar el campo crudo por `core/normalization.ts` — nunca se
 * compara un campo crudo contra otro crudo (ver README, decisión 3).
 * `null` significa "el campo no existía o quedó vacío tras normalizar", a
 * diferencia de `undefined` en `Contact` que significa "no capturado" — la
 * distinción importa para `matching.ts`: un campo `null` en ambos lados
 * nunca debe contar como "coincide", solo como "no aporta señal".
 */
export interface NormalizedContact {
  id: string;
  tenantId: TenantId;
  ownerUserId: string;
  normalizedName: string;
  normalizedEmails: string[];
  normalizedPhones: string[];
  normalizedTaxId: string | null;
  normalizedCompany: string | null;
  source: Contact;
}

/** Pesos relativos por campo usados por `scoreCandidatePair()`. Deben sumar
 * 1 — no se valida en tipos, se valida en runtime dentro de `matching.ts`
 * (ver comentario ahí). */
export interface FieldWeights {
  taxId: number;
  email: number;
  phone: number;
  name: number;
  company: number;
}

/** Desglose de similitud por campo para un par de contactos, en `[0, 1]`. */
export interface FieldSimilarityBreakdown {
  taxId: number | null;
  email: number | null;
  phone: number | null;
  name: number;
  company: number | null;
}

/**
 * Un par candidato a duplicado, siempre dentro del MISMO tenant.
 * `tenantId` se repite acá (en vez de derivarse implícitamente de
 * `contactA`/`contactB`) para que cualquier función que reciba un
 * `MatchCandidatePair` pueda validar `assertSameTenant()` sin tener que
 * cargar los contactos completos — ver `core/tenant-guard.ts`.
 */
export interface MatchCandidatePair {
  tenantId: TenantId;
  contactAId: string;
  contactBId: string;
  score: number;
  breakdown: FieldSimilarityBreakdown;
}

/** Estado de revisión de un grupo de posibles duplicados. String abierto con
 * autocompletado, mismo patrón que `AppointmentStatus` en `@modulos/scheduling`. */
export type DuplicateGroupStatus =
  | "pending_review"
  | "confirmed_duplicate"
  | "dismissed_not_duplicate"
  | "merged"
  | (string & {});

/**
 * Un grupo de 2+ contactos que el algoritmo de clustering considera
 * potencialmente el mismo contacto/cliente real. Puede cruzar
 * `ownerUserId` distintos (ese es justamente el caso de uso "entre
 * vendedores") pero NUNCA `tenantId` distintos.
 */
export interface DuplicateGroup {
  id: string;
  tenantId: TenantId;
  memberContactIds: string[];
  /** Mejor candidato a "sobreviviente" sugerido por `planMerge()`, no una
   * decisión final — un humano confirma antes de fusionar (ver README,
   * decisión 5, sobre por qué no hay auto-merge por defecto). */
  suggestedSurvivorId: string | null;
  status: DuplicateGroupStatus;
  /** Score máximo entre los pares que originaron este grupo. */
  maxPairScore: number;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
  reviewedByUserId?: string;
  reviewedAt?: IsoDateTime;
}

/** Estrategia de resolución de conflicto campo a campo al fusionar. String
 * abierto: un proyecto puede registrar su propia estrategia con nombre
 * propio en `MergeStrategy.fieldResolutions`. */
export type FieldResolutionRule = "most_complete" | "most_recent" | "prefer_survivor" | (string & {});

/**
 * Configuración de cómo resolver el contacto final al fusionar un
 * `DuplicateGroup`. No asume una única estrategia global: cada campo puede
 * tener su propia regla (ej. `email: "most_recent"`, `taxId: "most_complete"`).
 */
export interface MergeStrategy {
  /** Regla por defecto para cualquier campo no listado en `fieldResolutions`. */
  defaultRule: FieldResolutionRule;
  fieldResolutions?: Partial<Record<keyof NormalizedContact, FieldResolutionRule>>;
  /**
   * Umbral de score a partir del cual `planMerge()` podría marcar un plan
   * como auto-aplicable sin revisión humana. `undefined` (default más
   * seguro, ver README decisión 5) significa "nunca auto-fusionar": todo
   * `MergePlan` requiere `requiresApproval: true`.
   */
  autoMergeThreshold?: number;
}

/** Plan de fusión propuesto para un `DuplicateGroup`, aún no aplicado. */
export interface MergePlan {
  tenantId: TenantId;
  groupId: string;
  survivorContactId: string;
  discardedContactIds: string[];
  /** Valor final propuesto por campo, con el id del contacto de origen de
   * cada valor (para auditoría/explicabilidad de la fusión). */
  fieldResolutions: Record<string, { value: unknown; sourceContactId: string }>;
  requiresApproval: boolean;
}

/** Resultado de ejecutar un `MergePlan` contra el store real. */
export interface MergeExecutionResult {
  survivorContactId: string;
  mergedContactIds: string[];
  mergedAt: IsoDateTime;
}

/** Scope de visibilidad resuelto para un subject sobre sugerencias de
 * duplicados. Ver `src/visibility/types.ts` para el contrato completo. */
export type DuplicateVisibilityScope = "own" | "team" | "all" | "none";
