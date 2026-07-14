import type { TenantId } from "../types.js";

/**
 * Lógica pura, SÍ implementada completa (no es un stub) — es la pieza más
 * chica de todo el paquete y la más crítica: es el único mecanismo en
 * TypeScript que impide que dos contactos de tenants distintos lleguen a
 * compararse. Se implementa completa aunque el resto del paquete quede en
 * stubs (ver README, "Decisiones y supuestos", decisión 1) porque dejarla a
 * medias sería dejar el requisito de seguridad explícito del enunciado
 * ("cuidando explícitamente no cruzar datos entre tenants distintos") sin
 * ninguna garantía verificable.
 *
 * IMPORTANTE (mismo principio que `overlaps()` en `@modulos/scheduling` y
 * que toda la doctrina de RLS de este monorepo): esto es un gate de
 * aplicación (falla rápido y ruidoso en desarrollo/tests), NO el límite
 * real. El límite real es la RLS de `sql/rls-policies.sql` — ningún query
 * a la base debería poder traer filas de dos tenants distintos en primer
 * lugar. `assertSameTenant()` existe para blindar la lógica en memoria
 * (blocking, scoring, clustering) una vez que los datos ya están cargados,
 * cubriendo el caso en que un bug de integración junte contactos de
 * tenants distintos en el mismo array antes de llegar a este paquete.
 */
export class TenantMismatchError extends Error {
  readonly code = "TENANT_MISMATCH" as const;

  constructor(
    public readonly tenantIdA: TenantId,
    public readonly tenantIdB: TenantId,
    context?: string
  ) {
    super(
      `assertSameTenant: se intentó comparar/agrupar contactos de tenants distintos ` +
        `("${tenantIdA}" vs "${tenantIdB}")${context ? ` [${context}]` : ""}. ` +
        "Esto nunca debe ocurrir si el store que alimenta este paquete filtra por " +
        "tenant correctamente — ver README, decisión 1."
    );
    this.name = "TenantMismatchError";
  }
}

/**
 * Lanza `TenantMismatchError` si `a` y `b` no pertenecen al mismo tenant.
 * Debe ser la PRIMERA línea de cualquier función de este paquete que reciba
 * dos entidades potencialmente de tenants distintos (ver su uso como guard
 * inicial en `core/matching.ts`, incluso en funciones que todavía son
 * stubs de negocio).
 */
export function assertSameTenant(
  a: { tenantId: TenantId },
  b: { tenantId: TenantId },
  context?: string
): void {
  if (a.tenantId !== b.tenantId) {
    throw new TenantMismatchError(a.tenantId, b.tenantId, context);
  }
}

/**
 * Variante para N elementos (ej. antes de clusterizar un array completo de
 * candidatos en un `DuplicateGroup`). Compara todos contra el `tenantId` del
 * primer elemento — no es O(n²), es O(n).
 */
export function assertAllSameTenant(
  items: ReadonlyArray<{ tenantId: TenantId }>,
  context?: string
): void {
  const first = items[0];
  if (!first) return;
  for (const item of items.slice(1)) {
    assertSameTenant(first, item, context);
  }
}

/**
 * Partición defensiva: agrupa `items` por `tenantId` en vez de asumir que ya
 * vienen de un solo tenant. Pensada para el borde de entrada de operaciones
 * batch (ej. un cron que procesa "todos los tenants activos" en una sola
 * corrida): en vez de exigirle al llamador que ya haya separado por tenant,
 * esta función lo hace explícito y devuelve un `Map` en el que cada value es
 * garantizado de un solo tenant — cualquier función downstream (blocking,
 * matching) debe iterar este `Map` y procesar cada partición por separado,
 * nunca el array plano de entrada.
 */
export function partitionByTenant<T extends { tenantId: TenantId }>(
  items: readonly T[]
): Map<TenantId, T[]> {
  const partitions = new Map<TenantId, T[]>();
  for (const item of items) {
    const bucket = partitions.get(item.tenantId);
    if (bucket) {
      bucket.push(item);
    } else {
      partitions.set(item.tenantId, [item]);
    }
  }
  return partitions;
}
