import { describe, it, expect, beforeEach } from "vitest";
import {
  registerPolicy,
  getPolicy,
  hasPolicy,
  __clearPolicyRegistryForTests,
} from "../../src/authz/registry.js";

describe("registry", () => {
  beforeEach(() => {
    __clearPolicyRegistryForTests();
  });

  it("registra y recupera una policy", () => {
    const policy = () => true;
    registerPolicy("x.y", policy);
    expect(hasPolicy("x.y")).toBe(true);
    expect(getPolicy("x.y")).toBe(policy);
  });

  it("lanza si se intenta registrar dos veces la misma acción", () => {
    registerPolicy("x.y", () => true);
    expect(() => registerPolicy("x.y", () => false)).toThrow();
  });

  it("__clearPolicyRegistryForTests limpia el registry", () => {
    registerPolicy("x.y", () => true);
    __clearPolicyRegistryForTests();
    expect(hasPolicy("x.y")).toBe(false);
  });

  it("getPolicy devuelve undefined si no hay nada registrado", () => {
    expect(getPolicy("no.existe")).toBeUndefined();
  });

  it("hasPolicy es false para una acción sin registrar", () => {
    expect(hasPolicy("otra.accion")).toBe(false);
  });
});
