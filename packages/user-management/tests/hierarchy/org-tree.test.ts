import { describe, it, expect } from "vitest";
import {
  getAncestorIds,
  getDescendantIds,
  isDescendantOf,
  assertNoCycle,
  buildTree,
} from "../../src/hierarchy/org-tree.js";
import type { HierarchyNode } from "../../src/types.js";

// holding -> subsidiaria-a -> sucursal-1
//        -> subsidiaria-b
const nodes: HierarchyNode[] = [
  { id: "holding", parentId: null },
  { id: "subsidiaria-a", parentId: "holding" },
  { id: "subsidiaria-b", parentId: "holding" },
  { id: "sucursal-1", parentId: "subsidiaria-a" },
];

describe("getAncestorIds", () => {
  it("devuelve del más cercano al más lejano", () => {
    expect(getAncestorIds("sucursal-1", nodes)).toEqual(["subsidiaria-a", "holding"]);
  });

  it("vacío para la raíz", () => {
    expect(getAncestorIds("holding", nodes)).toEqual([]);
  });

  it("vacío para un id inexistente", () => {
    expect(getAncestorIds("no-existe", nodes)).toEqual([]);
  });
});

describe("getDescendantIds", () => {
  it("incluye todos los niveles, no solo hijos directos", () => {
    expect(getDescendantIds("holding", nodes).sort()).toEqual(
      ["subsidiaria-a", "subsidiaria-b", "sucursal-1"].sort()
    );
  });

  it("vacío para una hoja", () => {
    expect(getDescendantIds("sucursal-1", nodes)).toEqual([]);
  });
});

describe("isDescendantOf", () => {
  it("true a cualquier profundidad", () => {
    expect(isDescendantOf("sucursal-1", "holding", nodes)).toBe(true);
  });

  it("false para el propio nodo", () => {
    expect(isDescendantOf("holding", "holding", nodes)).toBe(false);
  });

  it("false para ramas no relacionadas", () => {
    expect(isDescendantOf("subsidiaria-b", "subsidiaria-a", nodes)).toBe(false);
  });
});

describe("assertNoCycle", () => {
  it("no lanza para un movimiento válido", () => {
    expect(() => assertNoCycle("subsidiaria-b", "subsidiaria-a", nodes)).not.toThrow();
  });

  it("lanza si el nodo se asigna a sí mismo como padre", () => {
    expect(() => assertNoCycle("holding", "holding", nodes)).toThrow(/propio padre/);
  });

  it("lanza si el nuevo padre es un descendiente del nodo movido", () => {
    // mover "holding" bajo "sucursal-1" invertiría la relación real -> ciclo
    expect(() => assertNoCycle("holding", "sucursal-1", nodes)).toThrow(/ciclo/);
  });

  it("no lanza si el nuevo padre es null (convertir en raíz)", () => {
    expect(() => assertNoCycle("subsidiaria-a", null, nodes)).not.toThrow();
  });
});

describe("buildTree", () => {
  it("reconstruye el árbol anidado", () => {
    const tree = buildTree(nodes);
    expect(tree).toHaveLength(1);
    expect(tree[0]?.node.id).toBe("holding");
    expect(tree[0]?.children.map((c) => c.node.id).sort()).toEqual(
      ["subsidiaria-a", "subsidiaria-b"].sort()
    );
  });

  it("trata un parentId huérfano como raíz adicional (no lo descarta)", () => {
    const withOrphan: HierarchyNode[] = [...nodes, { id: "huerfano", parentId: "no-existe" }];
    const tree = buildTree(withOrphan);
    expect(tree.map((t) => t.node.id)).toContain("huerfano");
  });
});
