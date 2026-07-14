import { describe, expect, it, beforeEach } from "vitest";
import { runRetentionSweep } from "../../src/retention/sweep.js";
import {
  registerRetentionPolicy,
  __clearRetentionRegistryForTests,
} from "../../src/retention/policy-registry.js";
import type { RetentionRecordRef } from "../../src/retention/types.js";

function createSink() {
  const entries: unknown[] = [];
  return {
    entries,
    sink: async (entry: unknown) => {
      entries.push(entry);
    },
  };
}

describe("runRetentionSweep()", () => {
  beforeEach(() => {
    __clearRetentionRegistryForTests();
  });

  it("lanza si no hay política registrada para el resourceType", async () => {
    const { sink } = createSink();
    await expect(
      runRetentionSweep("inexistente", {
        fetchDueCandidates: async () => [],
        applyExpiration: async () => {},
        auditSink: sink,
      })
    ).rejects.toThrow(/No hay política de retención registrada/);
  });

  it("aplica expiración a los registros vencidos y deja intactos los vigentes/legalHold", async () => {
    registerRetentionPolicy({ resourceType: "tickets", retentionMs: 1000, onExpire: "delete" });
    const { sink, entries } = createSink();
    const now = new Date("2026-07-14T00:00:00.000Z");

    const vencido: RetentionRecordRef = {
      id: "a",
      resourceType: "tickets",
      referenceDate: new Date(now.getTime() - 5000).toISOString(),
    };
    const vigente: RetentionRecordRef = {
      id: "b",
      resourceType: "tickets",
      referenceDate: new Date(now.getTime() - 10).toISOString(),
    };
    const conHold: RetentionRecordRef = {
      id: "c",
      resourceType: "tickets",
      referenceDate: new Date(now.getTime() - 5000).toISOString(),
      legalHold: true,
    };

    const expired: string[] = [];
    const result = await runRetentionSweep("tickets", {
      fetchDueCandidates: async () => [vencido, vigente, conHold],
      applyExpiration: async (record) => {
        expired.push(record.id);
      },
      auditSink: sink,
      now: () => now,
    });

    expect(expired).toEqual(["a"]);
    expect(result).toEqual({ resourceType: "tickets", evaluated: 3, purged: 1, kept: 2, errors: [] });
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      action: "retention.sweep",
      actorId: "system",
      metadata: { resourceType: "tickets", evaluated: 3, purged: 1, kept: 2, errorCount: 0 },
    });
  });

  it("un error al expirar UN registro no aborta el resto del barrido, y queda en errors", async () => {
    registerRetentionPolicy({ resourceType: "tickets", retentionMs: 0, onExpire: "delete" });
    const { sink } = createSink();
    const now = new Date("2026-07-14T00:00:00.000Z");

    const registros: RetentionRecordRef[] = [
      { id: "falla", resourceType: "tickets", referenceDate: new Date(now.getTime() - 1000).toISOString() },
      { id: "ok", resourceType: "tickets", referenceDate: new Date(now.getTime() - 1000).toISOString() },
    ];

    const procesados: string[] = [];
    const result = await runRetentionSweep("tickets", {
      fetchDueCandidates: async () => registros,
      applyExpiration: async (record) => {
        procesados.push(record.id);
        if (record.id === "falla") throw new Error("boom");
      },
      auditSink: sink,
      now: () => now,
    });

    // Ambos registros se intentaron, a pesar de que el primero falló.
    expect(procesados).toEqual(["falla", "ok"]);
    expect(result.purged).toBe(1);
    expect(result.errors).toEqual([{ recordId: "falla", message: "boom" }]);
  });

  it("un fallo del auditSink no hace fallar el sweep ni altera el resultado devuelto", async () => {
    registerRetentionPolicy({ resourceType: "tickets", retentionMs: 0, onExpire: "delete" });
    const failingSink = async () => {
      throw new Error("sink caído");
    };

    const result = await runRetentionSweep("tickets", {
      fetchDueCandidates: async () => [
        { id: "a", resourceType: "tickets", referenceDate: new Date(0).toISOString() },
      ],
      applyExpiration: async () => {},
      auditSink: failingSink,
    });

    expect(result.purged).toBe(1);
  });
});
