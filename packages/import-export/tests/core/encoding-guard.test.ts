import { describe, expect, it } from "vitest";
import { stripBomAndValidateUtf8 } from "../../src/core/encoding-guard.js";
import { ImportExportError } from "../../src/errors.js";

describe("stripBomAndValidateUtf8()", () => {
  it("lanza EMPTY_FILE con un archivo vacío", () => {
    expect(() => stripBomAndValidateUtf8(new Uint8Array())).toThrow(ImportExportError);
  });

  it("remueve el BOM UTF-8 si está presente", () => {
    const withBom = new Uint8Array([0xef, 0xbb, 0xbf, ...Buffer.from("a,b\n1,2", "utf-8")]);
    expect(stripBomAndValidateUtf8(withBom)).toBe("a,b\n1,2");
  });

  it("decodifica UTF-8 válido sin BOM tal cual", () => {
    const bytes = Buffer.from("nombre,ñandú\nJuan,sí", "utf-8");
    expect(stripBomAndValidateUtf8(bytes)).toBe("nombre,ñandú\nJuan,sí");
  });

  it("lanza INVALID_ENCODING con una secuencia de bytes que no es UTF-8 válido", () => {
    // 0xff 0xfe no es una secuencia UTF-8 válida.
    const invalid = new Uint8Array([0x61, 0xff, 0xfe, 0x62]);
    expect(() => stripBomAndValidateUtf8(invalid)).toThrow(ImportExportError);
  });

  it("lanza MALFORMED_CSV si el archivo parece binario (proporción alta de bytes de control)", () => {
    const binary = new Uint8Array(200).fill(0x01);
    expect(() => stripBomAndValidateUtf8(binary)).toThrow(ImportExportError);
  });
});
