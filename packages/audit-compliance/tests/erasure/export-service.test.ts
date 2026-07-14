import { describe, expect, it } from "vitest";
import { exportPersonalData } from "../../src/erasure/export-service.js";
import type { ExportableResource } from "../../src/erasure/types.js";

function createSink() {
  const entries: unknown[] = [];
  return {
    entries,
    sink: async (entry: unknown) => {
      entries.push(entry);
    },
  };
}

describe("exportPersonalData()", () => {
  it("arma un bundle con los datos de cada ExportableResource, agrupados por resourceType", async () => {
    const { sink } = createSink();
    const resources: ExportableResource[] = [
      { resourceType: "profile", collect: async () => [{ name: "Ana" }] },
      { resourceType: "orders", collect: async () => [{ id: "o1" }, { id: "o2" }] },
    ];

    const bundle = await exportPersonalData("user-1", { resources, auditSink: sink });

    expect(bundle.subjectId).toBe("user-1");
    expect(bundle.resources.profile).toEqual([{ name: "Ana" }]);
    expect(bundle.resources.orders).toEqual([{ id: "o1" }, { id: "o2" }]);
  });

  it("un origen sin datos devuelve un array vacío para ese resourceType, no se omite la clave", async () => {
    const { sink } = createSink();
    const resources: ExportableResource[] = [{ resourceType: "orders", collect: async () => [] }];

    const bundle = await exportPersonalData("user-1", { resources, auditSink: sink });

    expect(bundle.resources).toHaveProperty("orders");
    expect(bundle.resources.orders).toEqual([]);
  });

  it("si un origen falla al recolectar, no aborta el export completo: queda vacío para ese origen", async () => {
    const { sink } = createSink();
    const resources: ExportableResource[] = [
      { resourceType: "profile", collect: async () => [{ name: "Ana" }] },
      {
        resourceType: "roto",
        collect: async () => {
          throw new Error("falla de red");
        },
      },
    ];

    const bundle = await exportPersonalData("user-1", { resources, auditSink: sink });

    expect(bundle.resources.profile).toEqual([{ name: "Ana" }]);
    expect(bundle.resources.roto).toEqual([]);
  });

  it("audita 'gdpr.export' con conteos por resourceType, NUNCA el contenido de los datos", async () => {
    const { sink, entries } = createSink();
    const resources: ExportableResource[] = [
      { resourceType: "profile", collect: async () => [{ ssn: "secreto-no-debe-aparecer-en-audit" }] },
    ];

    await exportPersonalData("user-1", { resources, auditSink: sink }, { actorId: "operator-9" });

    expect(entries).toHaveLength(1);
    const entry = entries[0] as { action: string; actorId: string; targetId: string; metadata: unknown };
    expect(entry.action).toBe("gdpr.export");
    expect(entry.actorId).toBe("operator-9");
    expect(entry.targetId).toBe("user-1");
    expect(JSON.stringify(entry.metadata)).not.toContain("secreto-no-debe-aparecer-en-audit");
    expect(entry.metadata).toEqual({ resourceTypes: ["profile"], recordCounts: { profile: 1 } });
  });

  it("actorId por defecto es el propio subjectId (caso self-service)", async () => {
    const { sink, entries } = createSink();
    await exportPersonalData("user-1", { resources: [], auditSink: sink });
    expect((entries[0] as { actorId: string }).actorId).toBe("user-1");
  });
});
