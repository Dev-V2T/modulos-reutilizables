import { describe, expect, it } from "vitest";
import { erasePersonalData } from "../../src/erasure/erasure-service.js";
import type { ErasableResource } from "../../src/erasure/types.js";

function createSink() {
  const entries: unknown[] = [];
  return {
    entries,
    sink: async (entry: unknown) => {
      entries.push(entry);
    },
  };
}

describe("erasePersonalData()", () => {
  it("sin legal hold, ejecuta erase() y reporta action:'erased'", async () => {
    const { sink } = createSink();
    const resources: ErasableResource[] = [{ resourceType: "orders", erase: async () => ({ affected: 3 }) }];

    const result = await erasePersonalData("user-1", { resources, auditSink: sink });

    expect(result.outcomes).toEqual([{ resourceType: "orders", action: "erased", affected: 3 }]);
  });

  it("con legal hold y sin anonymize configurado, se saltea (skipped_legal_hold) y NUNCA llama a erase()", async () => {
    const { sink } = createSink();
    let eraseCalled = false;
    const resources: ErasableResource[] = [
      {
        resourceType: "invoices",
        hasLegalHold: async () => true,
        erase: async () => {
          eraseCalled = true;
          return { affected: 1 };
        },
      },
    ];

    const result = await erasePersonalData("user-1", { resources, auditSink: sink });

    expect(eraseCalled).toBe(false);
    expect(result.outcomes[0]).toMatchObject({ resourceType: "invoices", action: "skipped_legal_hold", affected: 0 });
  });

  it("con legal hold y anonymize configurado, anonimiza en vez de borrar", async () => {
    const { sink } = createSink();
    let eraseCalled = false;
    const resources: ErasableResource[] = [
      {
        resourceType: "invoices",
        hasLegalHold: async () => true,
        erase: async () => {
          eraseCalled = true;
          return { affected: 99 };
        },
        anonymize: async () => ({ affected: 1 }),
      },
    ];

    const result = await erasePersonalData("user-1", { resources, auditSink: sink });

    expect(eraseCalled).toBe(false);
    expect(result.outcomes[0]).toEqual({ resourceType: "invoices", action: "anonymized", affected: 1 });
  });

  it("un error en un origen se reporta como action:'error' y NO aborta el resto de los orígenes", async () => {
    const { sink } = createSink();
    const resources: ErasableResource[] = [
      {
        resourceType: "roto",
        erase: async () => {
          throw new Error("db caída");
        },
      },
      { resourceType: "orders", erase: async () => ({ affected: 2 }) },
    ];

    const result = await erasePersonalData("user-1", { resources, auditSink: sink });

    expect(result.outcomes).toHaveLength(2);
    expect(result.outcomes[0]).toMatchObject({ resourceType: "roto", action: "error", affected: 0, message: "db caída" });
    expect(result.outcomes[1]).toEqual({ resourceType: "orders", action: "erased", affected: 2 });
  });

  it("resource sin hasLegalHold se asume sin legal hold (false) y ejecuta erase()", async () => {
    const { sink } = createSink();
    const resources: ErasableResource[] = [{ resourceType: "orders", erase: async () => ({ affected: 5 }) }];
    const result = await erasePersonalData("user-1", { resources, auditSink: sink });
    expect(result.outcomes[0]?.action).toBe("erased");
  });

  it("audita 'gdpr.erasure' una sola vez con el resumen de outcomes", async () => {
    const { sink, entries } = createSink();
    const resources: ErasableResource[] = [
      { resourceType: "orders", erase: async () => ({ affected: 2 }) },
      { resourceType: "profile", erase: async () => ({ affected: 1 }) },
    ];

    await erasePersonalData("user-1", { resources, auditSink: sink }, { actorId: "operator-9" });

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      action: "gdpr.erasure",
      actorId: "operator-9",
      targetId: "user-1",
      metadata: {
        outcomes: [
          { resourceType: "orders", action: "erased", affected: 2 },
          { resourceType: "profile", action: "erased", affected: 1 },
        ],
      },
    });
  });
});
