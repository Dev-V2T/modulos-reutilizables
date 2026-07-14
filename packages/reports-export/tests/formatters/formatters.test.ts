import { describe, expect, it } from "vitest";
import {
  defaultAlignForFormat,
  formatDisplayValue,
  toExcelNativeValue,
} from "../../src/formatters/index.js";

describe("formatDisplayValue()", () => {
  it("devuelve cadena vacía para null/undefined en cualquier formato", () => {
    for (const format of ["string", "number", "currency", "date", "boolean"] as const) {
      expect(formatDisplayValue(null, format)).toBe("");
      expect(formatDisplayValue(undefined, format)).toBe("");
    }
  });

  it("formatea currency en ARS por defecto", () => {
    const text = formatDisplayValue(1234.5, "currency", { locale: "es-AR" });
    expect(text).toContain("1.234,50");
  });

  it("formatea currency con código override", () => {
    const text = formatDisplayValue(10, "currency", { locale: "en-US", currency: "USD" });
    expect(text).toBe("$10.00");
  });

  it("formatea percent asumiendo que el valor crudo es una fracción", () => {
    const text = formatDisplayValue(0.256, "percent", { locale: "en-US" });
    expect(text).toBe("25.6%");
  });

  it("formatea date/datetime a partir de Date, string ISO o epoch number", () => {
    const d = new Date("2026-07-14T10:30:00.000Z");
    expect(formatDisplayValue(d, "date", { locale: "en-US" })).toMatch(/Jul/);
    expect(formatDisplayValue("2026-07-14T10:30:00.000Z", "datetime", { locale: "en-US" })).toMatch(/2026/);
  });

  it("devuelve cadena vacía para una fecha inválida en vez de 'Invalid Date'", () => {
    expect(formatDisplayValue("no-es-una-fecha", "date")).toBe("");
  });

  it("formatea boolean con etiquetas en español por defecto", () => {
    expect(formatDisplayValue(true, "boolean")).toBe("Sí");
    expect(formatDisplayValue(false, "boolean")).toBe("No");
  });

  it("permite override de etiquetas boolean", () => {
    const opts = { booleanLabels: { true: "Yes", false: "No" } };
    expect(formatDisplayValue(true, "boolean", opts)).toBe("Yes");
  });

  it("format 'string' hace String() directo del valor", () => {
    expect(formatDisplayValue(42, "string")).toBe("42");
    expect(formatDisplayValue(false, "string")).toBe("false");
  });

  it("devuelve cadena vacía para un número no finito (NaN/string no numérica)", () => {
    expect(formatDisplayValue("abc", "number")).toBe("");
    expect(formatDisplayValue(Number.NaN, "integer")).toBe("");
  });
});

describe("defaultAlignForFormat()", () => {
  it("alinea a la derecha los formatos numéricos", () => {
    expect(defaultAlignForFormat("number")).toBe("right");
    expect(defaultAlignForFormat("integer")).toBe("right");
    expect(defaultAlignForFormat("currency")).toBe("right");
    expect(defaultAlignForFormat("percent")).toBe("right");
  });

  it("alinea a la izquierda el resto", () => {
    expect(defaultAlignForFormat("string")).toBe("left");
    expect(defaultAlignForFormat("date")).toBe("left");
    expect(defaultAlignForFormat("datetime")).toBe("left");
    expect(defaultAlignForFormat("boolean")).toBe("left");
  });
});

describe("toExcelNativeValue()", () => {
  it("devuelve un number nativo + numFmt para 'currency'", () => {
    const native = toExcelNativeValue(1500.5, "currency");
    expect(native.value).toBe(1500.5);
    expect(native.numFmt).toBeDefined();
  });

  it("devuelve una Date nativa + numFmt para 'date'/'datetime'", () => {
    const d = new Date("2026-01-01T00:00:00.000Z");
    const native = toExcelNativeValue(d, "datetime");
    expect(native.value).toBeInstanceOf(Date);
    expect(native.numFmt).toBeDefined();
  });

  it("cae a texto si el valor no es interpretable como el tipo nativo esperado", () => {
    const native = toExcelNativeValue("no-es-numero", "number");
    expect(native.value).toBe("");
    expect(native.numFmt).toBeUndefined();
  });

  it("boolean nativo se mantiene como boolean", () => {
    const native = toExcelNativeValue(true, "boolean");
    expect(native.value).toBe(true);
  });

  it("null/undefined siempre devuelve cadena vacía sin numFmt", () => {
    expect(toExcelNativeValue(null, "currency")).toEqual({ value: "" });
    expect(toExcelNativeValue(undefined, "date")).toEqual({ value: "" });
  });
});
