import { describe, expect, it } from "vitest";
import { AppError } from "@modulos/security-core";
import { assertValidSortConfig, resolveSortPreset } from "../../src/query/sort.js";
import type { SortPreset } from "../../src/types.js";

const presets: Record<string, SortPreset> = {
  recientes: { column: "created_at", dir: "desc", cursorKey: ["created_at", "id"] },
  nombre_asc: { column: "nombre", dir: "asc", cursorKey: ["nombre", "id"] },
};

describe("resolveSortPreset()", () => {
  it("devuelve el preset por defecto si no se envía `sort`", () => {
    expect(resolveSortPreset(presets, undefined, "recientes")).toBe(presets.recientes);
  });

  it("devuelve el preset elegido por key", () => {
    expect(resolveSortPreset(presets, "nombre_asc", "recientes")).toBe(presets.nombre_asc);
  });

  it("nunca acepta un nombre de columna crudo: lanza AppError VALIDATION_ERROR ante una key desconocida", () => {
    expect(() => resolveSortPreset(presets, "created_at", "recientes")).toThrow(AppError);
    try {
      resolveSortPreset(presets, "created_at", "recientes");
    } catch (e) {
      expect(e).toBeInstanceOf(AppError);
      expect((e as AppError).code).toBe("VALIDATION_ERROR");
    }
  });
});

describe("assertValidSortConfig()", () => {
  it("no lanza con una configuración válida", () => {
    expect(() => assertValidSortConfig(presets, "recientes", "cliente")).not.toThrow();
  });

  it("lanza si sortPresets está vacío", () => {
    expect(() => assertValidSortConfig({}, "recientes", "cliente")).toThrow(/no puede estar vacío/);
  });

  it("lanza si defaultSort no está en sortPresets", () => {
    expect(() => assertValidSortConfig(presets, "inexistente", "cliente")).toThrow(/no está presente/);
  });

  it("lanza si un preset no define cursorKey de 2 columnas", () => {
    // Objeto deliberadamente mal formado (cursorKey de 1 sola columna): se
    // construye sin tipar contra `SortPreset` y se castea recién al pasarlo,
    // para poder ejercitar la validación en runtime sin pelear con el tipo.
    const malos = {
      recientes: {
        column: "created_at",
        dir: "desc",
        cursorKey: ["created_at"],
      },
    } as unknown as Record<string, SortPreset>;
    expect(() => assertValidSortConfig(malos, "recientes", "cliente")).toThrow(/cursorKey/);
  });
});
