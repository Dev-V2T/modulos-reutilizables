import { describe, expect, it } from "vitest";
import {
  jaroSimilarity,
  jaroWinklerSimilarity,
  levenshteinDistance,
  levenshteinSimilarity,
} from "../../src/core/similarity.js";

describe("levenshteinDistance", () => {
  it("es 0 para strings idénticos", () => {
    expect(levenshteinDistance("juan perez", "juan perez")).toBe(0);
  });

  it("cuenta sustituciones simples", () => {
    expect(levenshteinDistance("gato", "pato")).toBe(1);
  });

  it("maneja strings vacíos", () => {
    expect(levenshteinDistance("", "abc")).toBe(3);
    expect(levenshteinDistance("abc", "")).toBe(3);
  });
});

describe("levenshteinSimilarity", () => {
  it("es 1 para strings idénticos", () => {
    expect(levenshteinSimilarity("acme", "acme")).toBe(1);
  });

  it("es menor a 1 para strings distintos", () => {
    expect(levenshteinSimilarity("acme", "acne")).toBeLessThan(1);
    expect(levenshteinSimilarity("acme", "acne")).toBeGreaterThan(0.5);
  });
});

describe("jaroSimilarity / jaroWinklerSimilarity", () => {
  it("es 1 para strings idénticos", () => {
    expect(jaroSimilarity("martha", "martha")).toBe(1);
    expect(jaroWinklerSimilarity("martha", "martha")).toBe(1);
  });

  it("es 0 si uno de los strings está vacío", () => {
    expect(jaroSimilarity("", "algo")).toBe(0);
  });

  it("jaro-winkler favorece prefijos comunes por encima de jaro plano", () => {
    // Ejemplo clásico de la literatura de Jaro-Winkler.
    const jaro = jaroSimilarity("martha", "marhta");
    const winkler = jaroWinklerSimilarity("martha", "marhta");
    expect(winkler).toBeGreaterThanOrEqual(jaro);
  });

  it("nombres con typo hacia el final siguen teniendo similitud alta", () => {
    expect(jaroWinklerSimilarity("juan perez", "juan peres")).toBeGreaterThan(0.9);
  });
});
