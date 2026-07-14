import { describe, expect, it } from "vitest";
import {
  createInMemoryIdempotencyStore,
  buildDefaultIdempotencyKey,
  stableStringify,
} from "../../src/core/idempotency.js";

describe("stableStringify()", () => {
  it("produce el mismo string sin importar el orden de construcción de las claves", () => {
    const a = { b: 1, a: 2 };
    const b = { a: 2, b: 1 };
    expect(stableStringify(a)).toBe(stableStringify(b));
  });

  it("es estable recursivamente en objetos anidados", () => {
    const a = { x: { z: 1, y: 2 }, w: [1, 2, 3] };
    const b = { w: [1, 2, 3], x: { y: 2, z: 1 } };
    expect(stableStringify(a)).toBe(stableStringify(b));
  });

  it("distingue contenido realmente distinto", () => {
    expect(stableStringify({ a: 1 })).not.toBe(stableStringify({ a: 2 }));
  });
});

describe("buildDefaultIdempotencyKey()", () => {
  it("es determinística: misma entrada produce la misma key", () => {
    const input = {
      plantillaId: "bienvenida",
      destinatario: { email: "ana@example.com" },
      datos: { nombre: "Ana" },
    };
    expect(buildDefaultIdempotencyKey(input)).toBe(buildDefaultIdempotencyKey(input));
  });

  it("prioriza userId sobre email/telefono/pushToken para la identidad", () => {
    const conUserId = buildDefaultIdempotencyKey({
      plantillaId: "t",
      destinatario: { userId: "u1", email: "a@example.com" },
      datos: {},
    });
    const soloEmailMismoUserId = buildDefaultIdempotencyKey({
      plantillaId: "t",
      destinatario: { userId: "u1", email: "b@example.com" },
      datos: {},
    });
    // Mismo userId, distinto email -> misma key (userId manda).
    expect(conUserId).toBe(soloEmailMismoUserId);
  });

  it("distintos `datos` producen distinta key", () => {
    const base = { plantillaId: "t", destinatario: { email: "a@example.com" } };
    const key1 = buildDefaultIdempotencyKey({ ...base, datos: { monto: 100 } });
    const key2 = buildDefaultIdempotencyKey({ ...base, datos: { monto: 200 } });
    expect(key1).not.toBe(key2);
  });
});

describe("createInMemoryIdempotencyStore()", () => {
  it("devuelve undefined para una key nunca escrita", async () => {
    const store = createInMemoryIdempotencyStore();
    expect(await store.get("nunca-existio")).toBeUndefined();
  });

  it("devuelve el record dentro del TTL", async () => {
    const store = createInMemoryIdempotencyStore();
    await store.put("k1", { estado: "enviado", ocurridoEn: "2026-01-01T00:00:00.000Z" }, 60_000);
    expect(await store.get("k1")).toEqual({ estado: "enviado", ocurridoEn: "2026-01-01T00:00:00.000Z" });
  });

  it("expira el record una vez pasado el TTL (usando un reloj inyectado)", async () => {
    let currentTime = new Date("2026-01-01T00:00:00.000Z");
    const store = createInMemoryIdempotencyStore(() => currentTime);

    await store.put("k1", { estado: "enviado", ocurridoEn: currentTime.toISOString() }, 1000);
    expect(await store.get("k1")).toBeDefined();

    currentTime = new Date(currentTime.getTime() + 1001);
    expect(await store.get("k1")).toBeUndefined();
  });
});
