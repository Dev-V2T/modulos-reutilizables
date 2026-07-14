import { describe, expect, it, vi, beforeEach } from "vitest";

// `authedAction()` (de @modulos/security-core) usa next/headers (origin check) y
// next/navigation (unstable_rethrow) a nivel de módulo. Se mockean acá con el
// mismo patrón que usa la propia test suite de security-core / notifications,
// para poder testear `createReportExportAction()` sin un runtime de Next.js real.
vi.mock("next/headers", () => ({
  headers: async () =>
    new Map<string, string>([
      ["origin", "https://app.example.com"],
      ["host", "app.example.com"],
    ]),
}));

vi.mock("next/navigation", () => ({
  unstable_rethrow: (e: unknown) => {
    if (e instanceof Error && e.message === "__NEXT_REDIRECT__") throw e;
  },
}));

import { createFakeSubject, createInMemoryAuditSink, resetPolicyRegistry } from "@modulos/security-core/testing";

import { createReportExportAction } from "../../src/security/export-action.js";
import type { ColumnDef, ReportDefinition } from "../../src/types.js";

interface Row {
  id: string;
  total: number;
}

const columns: ColumnDef<Row>[] = [
  { key: "id", header: "ID", accessor: (r) => r.id },
  { key: "total", header: "Total", accessor: (r) => r.total, format: "currency" },
];

const definition: ReportDefinition<Row> = {
  id: "ventas.listado",
  title: "Reporte de Ventas",
  columns,
};

const rows: Row[] = [
  { id: "1", total: 100 },
  { id: "2", total: 200 },
];

describe("createReportExportAction()", () => {
  beforeEach(() => {
    resetPolicyRegistry();
  });

  it("devuelve FORBIDDEN si el subject no tiene el permiso de la acción", async () => {
    const { sink } = createInMemoryAuditSink();
    const subjectSinPermiso = createFakeSubject({ permissions: [] });
    const loadRows = vi.fn(async () => rows);

    const action = createReportExportAction({
      action: "ventas:export",
      definition,
      loadRows,
      deps: { getCurrentUser: async () => subjectSinPermiso, auditSink: sink },
    });

    const result = await action({ format: "csv" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("FORBIDDEN");
    expect(loadRows).not.toHaveBeenCalled();
  });

  it("con permiso, exporta y devuelve Result ok con base64/filename/mimeType/rowCount", async () => {
    const { sink } = createInMemoryAuditSink();
    const subject = createFakeSubject({ id: "user-1", permissions: ["ventas:export"] });
    const loadRows = vi.fn(async () => rows);

    const action = createReportExportAction({
      action: "ventas:export",
      definition,
      loadRows,
      deps: { getCurrentUser: async () => subject, auditSink: sink },
    });

    const result = await action({ format: "csv" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.format).toBe("csv");
      expect(result.data.rowCount).toBe(2);
      expect(result.data.mimeType).toContain("text/csv");
      expect(typeof result.data.base64).toBe("string");
      const decoded = Buffer.from(result.data.base64, "base64").toString("utf8");
      expect(decoded).toContain("ID,Total");
    }
    expect(loadRows).toHaveBeenCalledTimes(1);
  });

  it("rechaza (VALIDATION_ERROR) una columna que no está en la whitelist de la definición", async () => {
    const { sink } = createInMemoryAuditSink();
    const subject = createFakeSubject({ permissions: ["ventas:export"] });
    const loadRows = vi.fn(async () => rows);

    const action = createReportExportAction({
      action: "ventas:export",
      definition,
      loadRows,
      deps: { getCurrentUser: async () => subject, auditSink: sink },
    });

    const result = await action({ format: "csv", columns: ["columna-inventada"] });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("VALIDATION_ERROR");
    expect(loadRows).not.toHaveBeenCalled();
  });

  it("rechaza (VALIDATION_ERROR) un input con campos no declarados (mass-assignment)", async () => {
    const { sink } = createInMemoryAuditSink();
    const subject = createFakeSubject({ permissions: ["ventas:export"] });
    const loadRows = vi.fn(async () => rows);

    const action = createReportExportAction({
      action: "ventas:export",
      definition,
      loadRows,
      deps: { getCurrentUser: async () => subject, auditSink: sink },
    });

    const result = await action({ format: "csv", extraField: "inyeccion" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("VALIDATION_ERROR");
  });

  it("mapea TOO_MANY_ROWS (propio) a VALIDATION_ERROR (ErrorCode de security-core)", async () => {
    const { sink } = createInMemoryAuditSink();
    const subject = createFakeSubject({ permissions: ["ventas:export"] });
    const loadRows = vi.fn(async () => rows);

    const action = createReportExportAction({
      action: "ventas:export",
      definition,
      loadRows,
      maxRows: 1,
      deps: { getCurrentUser: async () => subject, auditSink: sink },
    });

    const result = await action({ format: "csv" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("VALIDATION_ERROR");
  });

  it("audita solo forma del export (formato/columnas/cantidad), nunca el contenido de las filas", async () => {
    const { sink, entries } = createInMemoryAuditSink();
    const subject = createFakeSubject({ id: "user-42", permissions: ["ventas:export"] });
    const loadRows = vi.fn(async () => rows);

    const action = createReportExportAction({
      action: "ventas:export",
      definition,
      loadRows,
      deps: { getCurrentUser: async () => subject, auditSink: sink },
    });

    await action({ format: "csv", columns: ["total"] });
    // La auditoría es fire-and-forget (no bloqueante) dentro de authedAction();
    // se espera un microtask extra para que el `.catch()` del sink corra.
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(entries).toHaveLength(1);
    expect(entries[0]?.metadata).toEqual({
      reportId: "ventas.listado",
      format: "csv",
      rowCount: 2,
      columnCount: 1,
      columns: ["total"],
    });
    expect(JSON.stringify(entries[0])).not.toContain("100");
    expect(JSON.stringify(entries[0])).not.toContain("200");
  });

  it("respeta loadResource y corta con NOT_FOUND si devuelve undefined", async () => {
    const { sink } = createInMemoryAuditSink();
    const subject = createFakeSubject({ permissions: ["ventas:export"] });
    const loadRows = vi.fn(async () => rows);

    const action = createReportExportAction<Row, { org: string }>({
      action: "ventas:export",
      definition,
      loadResource: async () => undefined,
      loadRows,
      deps: { getCurrentUser: async () => subject, auditSink: sink },
    });

    const result = await action({ format: "csv" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("NOT_FOUND");
    expect(loadRows).not.toHaveBeenCalled();
  });
});
