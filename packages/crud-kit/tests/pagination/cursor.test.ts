import { describe, expect, it } from "vitest";
import { AppError } from "@modulos/security-core";
import { decodeCursor, encodeCursor, paginateKeyset, type KeysetRunner } from "../../src/pagination/cursor.js";
import type { SortPreset } from "../../src/types.js";

describe("encodeCursor() / decodeCursor()", () => {
  it("hace roundtrip de un par de valores", () => {
    const cursor = encodeCursor(["2026-01-01T00:00:00.000Z", "id-123"]);
    expect(decodeCursor(cursor)).toEqual(["2026-01-01T00:00:00.000Z", "id-123"]);
  });

  it("hace roundtrip de valores numéricos y null", () => {
    const cursor = encodeCursor([42, null]);
    expect(decodeCursor(cursor)).toEqual([42, null]);
  });

  it("rechaza un cursor que no es base64/JSON válido con AppError VALIDATION_ERROR", () => {
    expect(() => decodeCursor("no-es-base64-json-!!!")).toThrow(AppError);
    try {
      decodeCursor("no-es-base64-json-!!!");
    } catch (e) {
      expect((e as AppError).code).toBe("VALIDATION_ERROR");
    }
  });

  it("rechaza un cursor que decodifica a un array de longitud distinta de 2", () => {
    const badCursor = Buffer.from(JSON.stringify(["solo-uno"]), "utf8").toString("base64url");
    expect(() => decodeCursor(badCursor)).toThrow(AppError);
  });

  it("rechaza un cursor con valores de tipo no soportado (objeto anidado)", () => {
    const badCursor = Buffer.from(JSON.stringify([{ nested: true }, "x"]), "utf8").toString("base64url");
    expect(() => decodeCursor(badCursor)).toThrow(AppError);
  });

  it("rechaza JSON válido que no es un array (ej. un objeto)", () => {
    const badCursor = Buffer.from(JSON.stringify({ a: 1, b: 2 }), "utf8").toString("base64url");
    expect(() => decodeCursor(badCursor)).toThrow(AppError);
  });
});

const preset: SortPreset = { column: "created_at", dir: "desc", cursorKey: ["created_at", "id"] };

type Row = { id: string; created_at: string };

function makeRunner(rows: Row[]): KeysetRunner<Row> {
  return {
    async queryFirst(limit) {
      return rows.slice(0, limit);
    },
    async queryTie(val1, val2, limit) {
      return rows
        .filter((r) => r.created_at === val1 && r.id > (val2 as string))
        .slice(0, limit);
    },
    async queryRest(val1, limit) {
      return rows.filter((r) => r.created_at < (val1 as string)).slice(0, limit);
    },
  };
}

describe("paginateKeyset()", () => {
  it("primera página (sin cursor): trae hasta `limit`, marca hasMore si sobra", async () => {
    const rows: Row[] = [
      { id: "1", created_at: "2026-01-03" },
      { id: "2", created_at: "2026-01-02" },
      { id: "3", created_at: "2026-01-01" },
    ];
    const page = await paginateKeyset(makeRunner(rows), undefined, 2, preset);
    expect(page.items).toHaveLength(2);
    expect(page.items.map((r) => r.id)).toEqual(["1", "2"]);
    expect(page.hasMore).toBe(true);
    expect(page.nextCursor).not.toBeNull();
  });

  it("última página: hasMore false y nextCursor null", async () => {
    const rows: Row[] = [
      { id: "1", created_at: "2026-01-03" },
      { id: "2", created_at: "2026-01-02" },
    ];
    const page = await paginateKeyset(makeRunner(rows), undefined, 10, preset);
    expect(page.items).toHaveLength(2);
    expect(page.hasMore).toBe(false);
    expect(page.nextCursor).toBeNull();
  });

  it("con cursor: agota primero las filas empatadas (queryTie) antes de queryRest", async () => {
    // Simula una tabla con 2 filas con el mismo created_at que el cursor
    // (desempatadas por id) y una fila con created_at estrictamente menor.
    const runner: KeysetRunner<Row> = {
      queryFirst: async () => {
        throw new Error("no debería llamarse: hay cursor");
      },
      queryTie: async (val1, val2, limit) => {
        expect(val1).toBe("2026-01-02");
        expect(val2).toBe("5");
        return [{ id: "6", created_at: "2026-01-02" }].slice(0, limit);
      },
      queryRest: async (val1, limit) => {
        expect(val1).toBe("2026-01-02");
        return [{ id: "7", created_at: "2026-01-01" }].slice(0, limit);
      },
    };

    const page = await paginateKeyset(runner, ["2026-01-02", "5"], 2, preset);
    expect(page.items.map((r) => r.id)).toEqual(["6", "7"]);
    expect(page.hasMore).toBe(false);
  });

  it("no llama a queryRest si queryTie ya llenó la página + 1 (detección de hasMore)", async () => {
    let restCalled = false;
    const runner: KeysetRunner<Row> = {
      queryFirst: async () => {
        throw new Error("no debería llamarse");
      },
      queryTie: async (_v1, _v2, limit) =>
        Array.from({ length: limit }, (_, i) => ({ id: String(i), created_at: "2026-01-02" })),
      queryRest: async () => {
        restCalled = true;
        return [];
      },
    };

    const page = await paginateKeyset(runner, ["2026-01-02", "0"], 2, preset);
    expect(restCalled).toBe(false);
    expect(page.items).toHaveLength(2);
    expect(page.hasMore).toBe(true);
  });

  it("página vacía: hasMore false y nextCursor null", async () => {
    const page = await paginateKeyset(makeRunner([]), undefined, 5, preset);
    expect(page.items).toEqual([]);
    expect(page.hasMore).toBe(false);
    expect(page.nextCursor).toBeNull();
  });
});
