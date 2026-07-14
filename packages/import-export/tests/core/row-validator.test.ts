import { describe, expect, it } from "vitest";
import { validateRow } from "../../src/core/row-validator.js";
import type { ImportColumnDef } from "../../src/types.js";

interface Contact {
  nombre: string;
  edad: number;
  activo: boolean;
  email: string;
  estado: string;
  fechaAlta: Date | null;
}

const columns: ImportColumnDef<Contact>[] = [
  { header: "Nombre", field: "nombre", type: "string", required: true },
  { header: "Edad", field: "edad", type: "integer", required: true },
  { header: "Activo", field: "activo", type: "boolean", required: true },
  { header: "Email", field: "email", type: "email", required: true },
  { header: "Estado", field: "estado", type: "enum", enumValues: ["activo", "inactivo"], required: true },
  { header: "FechaAlta", field: "fechaAlta", type: "date", nullable: true },
];

describe("validateRow()", () => {
  it("valida y coerciona una fila completamente correcta", () => {
    const result = validateRow<Contact>(
      {
        Nombre: "Ana",
        Edad: "30",
        Activo: "si",
        Email: "ana@test.com",
        Estado: "activo",
        FechaAlta: "2026-01-15",
      },
      columns,
      1
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.nombre).toBe("Ana");
      expect(result.data.edad).toBe(30);
      expect(result.data.activo).toBe(true);
      expect(result.data.fechaAlta).toBeInstanceOf(Date);
    }
  });

  it("acumula TODOS los errores de la fila, no solo el primero", () => {
    const result = validateRow<Contact>(
      { Nombre: "", Edad: "no-es-numero", Activo: "tal-vez", Email: "no-es-email", Estado: "bloqueado", FechaAlta: "" },
      columns,
      5
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors).toHaveLength(5);
      expect(result.errors.every((e) => e.row === 5)).toBe(true);
      expect(result.errors.find((e) => e.field === "nombre")?.code).toBe("MISSING_REQUIRED_FIELD");
      expect(result.errors.find((e) => e.field === "edad")?.code).toBe("TYPE_MISMATCH");
      expect(result.errors.find((e) => e.field === "estado")?.code).toBe("INVALID_ENUM_VALUE");
    }
  });

  it("una columna nullable vacía se resuelve a null sin error", () => {
    const result = validateRow<Contact>(
      { Nombre: "Ana", Edad: "30", Activo: "si", Email: "ana@test.com", Estado: "activo", FechaAlta: "" },
      columns,
      1
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.fechaAlta).toBeNull();
    }
  });

  it("rechaza una fecha no-ISO (ej. dd/mm/yyyy) para evitar ambigüedad regional", () => {
    const result = validateRow<Contact>(
      { Nombre: "Ana", Edad: "30", Activo: "si", Email: "ana@test.com", Estado: "activo", FechaAlta: "15/01/2026" },
      columns,
      1
    );
    expect(result.ok).toBe(false);
  });

  it("aplica refine() después de la coerción de tipo", () => {
    interface EdadOnly {
      edad: number;
    }
    const columnsWithRefine: ImportColumnDef<EdadOnly>[] = [
      {
        header: "Edad",
        field: "edad",
        type: "integer",
        required: true,
        refine: (value) =>
          typeof value === "number" && value >= 18
            ? { ok: true, value }
            : { ok: false, message: "Edad debe ser mayor o igual a 18." },
      },
    ];
    const result = validateRow<EdadOnly>({ Edad: "15" }, columnsWithRefine, 1);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors[0]?.code).toBe("REFINE_FAILED");
    }
  });
});
