import { describe, expect, it } from "vitest";
import { clampPage, clampPageSize, offsetRange } from "../../src/pagination/offset.js";

describe("clampPage()", () => {
  it("default a 1 si es undefined", () => {
    expect(clampPage(undefined)).toBe(1);
  });

  it("default a 1 si es 0, negativo o no finito", () => {
    expect(clampPage(0)).toBe(1);
    expect(clampPage(-5)).toBe(1);
    expect(clampPage(Number.NaN)).toBe(1);
    expect(clampPage(Number.POSITIVE_INFINITY)).toBe(1);
  });

  it("trunca decimales", () => {
    expect(clampPage(3.9)).toBe(3);
  });

  it("respeta un valor válido", () => {
    expect(clampPage(7)).toBe(7);
  });
});

describe("clampPageSize()", () => {
  const opts = { default: 20, max: 100 };

  it("usa el default si es undefined", () => {
    expect(clampPageSize(undefined, opts)).toBe(20);
  });

  it("nunca supera `max`, ni con valores absurdamente grandes", () => {
    expect(clampPageSize(999_999, opts)).toBe(100);
  });

  it("usa el default ante valores inválidos (0, negativo, no finito)", () => {
    expect(clampPageSize(0, opts)).toBe(20);
    expect(clampPageSize(-10, opts)).toBe(20);
    expect(clampPageSize(Number.NaN, opts)).toBe(20);
  });

  it("respeta un valor válido dentro del rango", () => {
    expect(clampPageSize(50, opts)).toBe(50);
  });
});

describe("offsetRange()", () => {
  it("calcula from/to para la página 1", () => {
    expect(offsetRange(1, 20)).toEqual({ from: 0, to: 19 });
  });

  it("calcula from/to para páginas posteriores", () => {
    expect(offsetRange(3, 10)).toEqual({ from: 20, to: 29 });
  });
});
