import type {
  DuplicateGroup,
  MergeExecutionResult,
  MergePlan,
  MergeStrategy,
  NormalizedContact,
  TenantId,
} from "../types.js";
import { assertAllSameTenant } from "./tenant-guard.js";
import type { Result } from "../result.js";

/**
 * Estrategia por defecto: `most_complete` para todo campo no listado
 * explícitamente, y SIN `autoMergeThreshold` (`undefined`) — ver README,
 * decisión 5: toda fusión requiere confirmación humana por defecto, sin
 * excepción, sin importar cuán alto sea el score del par. Un proyecto que
 * quiera auto-merge para scores extremadamente altos (ej. `taxId` idéntico)
 * debe configurarlo explícitamente pasando su propio `MergeStrategy` — nunca
 * es el comportamiento implícito de este paquete.
 */
export const DEFAULT_MERGE_STRATEGY: MergeStrategy = {
  defaultRule: "most_complete",
};

/**
 * STUB — diseño fijado, algoritmo documentado. Arma un `MergePlan` a partir
 * de un `DuplicateGroup` ya confirmado por un humano (`status ===
 * "confirmed_duplicate"`) y los `NormalizedContact` completos de sus
 * miembros. NO ejecuta ninguna escritura — solo calcula qué se ESCRIBIRÍA.
 *
 * Valida con `assertAllSameTenant()` como primera línea (implementado, no
 * stub) antes de tocar cualquier lógica de negocio — mismo criterio que
 * `scoreCandidatePair()` en `core/matching.ts`.
 *
 * Algoritmo previsto por campo, según la regla resuelta (`defaultRule` o el
 * override en `fieldResolutions`):
 * - `"most_complete"`: el valor no vacío más largo/detallado entre los
 *   miembros (ej. el email con más caracteres, el array de teléfonos con
 *   más elementos concatenado y deduplicado).
 * - `"most_recent"`: el valor del contacto con `updatedAt` más reciente
 *   entre los miembros que tengan ese campo con valor.
 * - `"prefer_survivor"`: siempre el valor del `survivorContactId` elegido
 *   (aunque esté vacío) — para campos donde mezclar fuentes no tiene
 *   sentido de negocio (ej. un `metadata` de configuración específico de
 *   cómo ese contacto entró al sistema).
 *
 * `requiresApproval` previsto: `true` salvo que
 * `strategy.autoMergeThreshold` esté definido Y `group.maxPairScore` lo
 * supere — y aun así, ver README decisión 5 sobre por qué el default dejado
 * en este paquete nunca activa esa rama (`DEFAULT_MERGE_STRATEGY` no define
 * el umbral).
 */
export function planMerge(
  group: DuplicateGroup,
  members: NormalizedContact[],
  _strategy: MergeStrategy = DEFAULT_MERGE_STRATEGY
): MergePlan {
  assertAllSameTenant([{ tenantId: group.tenantId }, ...members], "planMerge");

  throw new Error("planMerge() no implementado — ver algoritmo documentado en core/merge.ts.");
}

/**
 * Contrato mínimo que el proyecto consumidor debe implementar sobre su
 * propia tabla de contactos para poder ejecutar un `MergePlan`. Ver README,
 * decisión 2, sobre por qué este paquete no impone una tabla de contactos
 * propia: el store es una costura inyectable, igual que `AppointmentStore`
 * en `@modulos/scheduling` o `IdempotencyStore` en `@modulos/notifications`.
 *
 * Todo método recibe `tenantId` explícito y las implementaciones DEBEN
 * incluirlo en cada query (`WHERE tenant_id = $1`) además de confiar en RLS
 * — defensa en profundidad, mismo principio que documenta
 * `@modulos/security-core` sobre `authedAction()` + RLS como dos capas
 * independientes, ninguna sustituta de la otra.
 */
export interface ContactMergeStore {
  /** Debe ejecutarse dentro de UNA transacción: reasignar toda referencia
   * (pedidos, notas, actividades — desconocidas para este paquete) de los
   * `discardedContactIds` hacia `survivorContactId`, y luego eliminar o
   * marcar como fusionados los contactos descartados. Si cualquier paso
   * falla, la transacción entera debe revertirse — un merge parcial (ej.
   * pedidos reasignados pero contacto original no eliminado) es peor que no
   * fusionar nada. */
  applyMergePlan(tenantId: TenantId, plan: MergePlan): Promise<Result<MergeExecutionResult>>;
}

/**
 * STUB — envoltorio fino sobre `ContactMergeStore.applyMergePlan()` que
 * valida `plan.tenantId` contra el `tenantId` recibido explícitamente antes
 * de delegar (mismo patrón defensivo que el resto del paquete: nunca confiar
 * en que el `tenantId` embebido en un objeto ya cargado sea correcto sin
 * validarlo contra el contexto de quien llama).
 */
export async function executeMerge(
  tenantId: TenantId,
  plan: MergePlan,
  _store: ContactMergeStore
): Promise<Result<MergeExecutionResult>> {
  if (plan.tenantId !== tenantId) {
    throw new Error(
      `executeMerge: tenantId del contexto ("${tenantId}") no coincide con ` +
        `plan.tenantId ("${plan.tenantId}") — ver README, decisión 1.`
    );
  }

  throw new Error("executeMerge() no implementado — ver core/merge.ts.");
}
