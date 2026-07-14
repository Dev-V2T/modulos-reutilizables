import { describe, expect, it } from "vitest";
import {
  assertAllSameTenant,
  assertSameTenant,
  partitionByTenant,
  TenantMismatchError,
} from "../../src/core/tenant-guard.js";

describe("assertSameTenant", () => {
  it("no lanza si ambos tienen el mismo tenantId", () => {
    expect(() =>
      assertSameTenant({ tenantId: "tenant-a" }, { tenantId: "tenant-a" })
    ).not.toThrow();
  });

  it("lanza TenantMismatchError si los tenantId difieren", () => {
    expect(() => assertSameTenant({ tenantId: "tenant-a" }, { tenantId: "tenant-b" })).toThrow(
      TenantMismatchError
    );
  });
});

describe("assertAllSameTenant", () => {
  it("no lanza con un array vacío o de un solo elemento", () => {
    expect(() => assertAllSameTenant([])).not.toThrow();
    expect(() => assertAllSameTenant([{ tenantId: "tenant-a" }])).not.toThrow();
  });

  it("lanza si cualquier elemento posterior al primero difiere de tenant", () => {
    expect(() =>
      assertAllSameTenant([
        { tenantId: "tenant-a" },
        { tenantId: "tenant-a" },
        { tenantId: "tenant-b" },
      ])
    ).toThrow(TenantMismatchError);
  });
});

describe("partitionByTenant", () => {
  it("agrupa por tenantId sin mezclar particiones", () => {
    const items = [
      { tenantId: "tenant-a", id: 1 },
      { tenantId: "tenant-b", id: 2 },
      { tenantId: "tenant-a", id: 3 },
    ];
    const partitions = partitionByTenant(items);

    expect(partitions.size).toBe(2);
    expect(partitions.get("tenant-a")).toEqual([
      { tenantId: "tenant-a", id: 1 },
      { tenantId: "tenant-a", id: 3 },
    ]);
    expect(partitions.get("tenant-b")).toEqual([{ tenantId: "tenant-b", id: 2 }]);
  });
});
