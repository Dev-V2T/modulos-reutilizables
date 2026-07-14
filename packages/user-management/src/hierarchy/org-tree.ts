import type { HierarchyNode, TreeNode } from "../types.js";

/**
 * Helpers de árbol PUROS (sin I/O, sin Supabase) sobre cualquier lista plana
 * de nodos con forma `HierarchyNode` — `Organization[]` y `Team[]` encajan
 * ambos sin adaptar nada porque comparten `{ id, parentId }` una vez
 * proyectados (ver `toHierarchyNodes`). Se implementan completos (no como
 * stub) porque son lógica pura, barata de tener bien hecha y de valor real
 * incluso sin la capa de datos: cualquier service que sí toque Postgres
 * (`organizations/organization-service.ts`, `teams/team-service.ts`) debe
 * apoyarse en ESTOS helpers para validar jerarquía antes de escribir, en vez
 * de reimplementar el recorrido del árbol inline.
 *
 * Complejidad: todas las funciones son O(n) o O(n·profundidad) sobre la
 * lista completa de nodos de la organización. Para el tamaño esperado de
 * una jerarquía organizacional (decenas a bajos cientos de nodos, no
 * millones) esto es preferible a mantener una columna de "materialized
 * path" o "closure table" en la base — ver README §"Decisiones y supuestos"
 * punto 3 para la alternativa descartada y por qué.
 */

/** Proyecta `Organization[]`/`Team[]` (con su campo de padre específico) a
 * la forma genérica `HierarchyNode[]` que consumen el resto de funciones. */
export function toHierarchyNodes<T extends { id: string }>(
  items: readonly T[],
  getParentId: (item: T) => string | null
): HierarchyNode[] {
  return items.map((item) => ({ id: item.id, parentId: getParentId(item) }));
}

/** IDs de todos los ancestros de `nodeId`, del más cercano (padre directo) al
 * más lejano (raíz). Lista vacía si `nodeId` es raíz o no existe. Corta si
 * detecta un ciclo (no debería poder ocurrir si `assertNoCycle` se respetó
 * en cada escritura, pero nunca hace un loop infinito ante datos corruptos). */
export function getAncestorIds(nodeId: string, nodes: readonly HierarchyNode[]): string[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const ancestors: string[] = [];
  const seen = new Set<string>([nodeId]);

  let current = byId.get(nodeId);
  while (current?.parentId) {
    if (seen.has(current.parentId)) break; // ciclo defensivo — nunca debería pasar
    ancestors.push(current.parentId);
    seen.add(current.parentId);
    current = byId.get(current.parentId);
  }
  return ancestors;
}

/** IDs de todos los descendientes de `nodeId` (hijos, nietos, ...), sin
 * incluir a `nodeId` mismo. Orden: BFS por nivel. */
export function getDescendantIds(nodeId: string, nodes: readonly HierarchyNode[]): string[] {
  const childrenByParent = new Map<string, string[]>();
  for (const n of nodes) {
    if (n.parentId === null) continue;
    const list = childrenByParent.get(n.parentId) ?? [];
    list.push(n.id);
    childrenByParent.set(n.parentId, list);
  }

  const descendants: string[] = [];
  const queue = [...(childrenByParent.get(nodeId) ?? [])];
  const seen = new Set<string>();

  while (queue.length > 0) {
    const id = queue.shift() as string;
    if (seen.has(id)) continue; // ciclo defensivo
    seen.add(id);
    descendants.push(id);
    queue.push(...(childrenByParent.get(id) ?? []));
  }
  return descendants;
}

/** true si `candidateId` está en el subárbol de `ancestorId` (a cualquier
 * profundidad). Un nodo NO es descendiente de sí mismo. */
export function isDescendantOf(
  candidateId: string,
  ancestorId: string,
  nodes: readonly HierarchyNode[]
): boolean {
  if (candidateId === ancestorId) return false;
  return getAncestorIds(candidateId, nodes).includes(ancestorId);
}

/**
 * Debe llamarse ANTES de persistir un cambio de padre (`moveOrganization`,
 * `moveTeam`). Lanza si asignarle `newParentId` a `nodeId` crearía un ciclo
 * (incluido el caso trivial `newParentId === nodeId`). Nunca devuelve
 * `false` en silencio — un ciclo en una jerarquía organizacional es un bug
 * de datos, no un caso de negocio a tolerar.
 */
export function assertNoCycle(
  nodeId: string,
  newParentId: string | null,
  nodes: readonly HierarchyNode[]
): void {
  if (newParentId === null) return;
  if (newParentId === nodeId) {
    throw new Error(`[user-management] "${nodeId}" no puede ser su propio padre.`);
  }
  // Si el padre propuesto es descendiente del nodo que se mueve, el nuevo
  // link crearía un ciclo (el nodo terminaría siendo ancestro de sí mismo).
  if (isDescendantOf(newParentId, nodeId, nodes)) {
    throw new Error(
      `[user-management] mover "${nodeId}" bajo "${newParentId}" crearía un ciclo: ` +
        `"${newParentId}" es actualmente descendiente de "${nodeId}".`
    );
  }
}

/** Reconstruye el árbol completo (o bosque, si hay múltiples raíces) a
 * partir de la lista plana. Uso típico: renderizar un selector jerárquico
 * en la UI. Nodos huérfanos (parentId apunta a un id inexistente) se tratan
 * como raíces adicionales — no se descartan silenciosamente. */
export function buildTree<T extends HierarchyNode>(nodes: readonly T[]): TreeNode<T>[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const childrenByParent = new Map<string, T[]>();
  const roots: T[] = [];

  for (const n of nodes) {
    if (n.parentId !== null && byId.has(n.parentId)) {
      const list = childrenByParent.get(n.parentId) ?? [];
      list.push(n);
      childrenByParent.set(n.parentId, list);
    } else {
      roots.push(n);
    }
  }

  function toTreeNode(n: T): TreeNode<T> {
    return { node: n, children: (childrenByParent.get(n.id) ?? []).map(toTreeNode) };
  }

  return roots.map(toTreeNode);
}
