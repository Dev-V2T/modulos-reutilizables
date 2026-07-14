import { describe, expect, it } from "vitest";
import { buildImportAuditMetadata } from "../../src/security/audit-metadata.js";
import type { ImportReport } from "../../src/types.js";

describe("buildImportAuditMetadata()", () => {
  it("nunca incluye el message ni el field de un RowError (podrían contener fragmentos del archivo)", () => {
    const report: ImportReport = {
      totalRows: 2,
      validRows: 1,
      errorRows: 1,
      committed: false,
      sourceFileHash: "abc123",
      errors: [
        {
          row: 2,
          field: "email",
          code: "TYPE_MISMATCH",
          message: '"Email" debe ser un email válido (recibido: "dato-sensible@ejemplo.com").',
        },
      ],
    };

    const metadata = buildImportAuditMetadata({ templateId: "contactos", report });
    const serialized = JSON.stringify(metadata);

    expect(serialized).not.toContain("dato-sensible");
    expect(serialized).not.toContain("recibido");
    expect(metadata.errorCodeTally).toEqual({ TYPE_MISMATCH: 1 });
    expect(metadata.totalRows).toBe(2);
    expect(metadata.sourceFileHash).toBe("abc123");
  });
});
