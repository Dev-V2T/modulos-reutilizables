import { describe, expect, it, beforeEach } from "vitest";
import {
  registerRetentionPolicy,
  getRetentionPolicy,
  hasRetentionPolicy,
  listRetentionPolicies,
  __clearRetentionRegistryForTests,
} from "../../src/retention/policy-registry.js";

describe("retention policy registry", () => {
  beforeEach(() => {
    __clearRetentionRegistryForTests();
  });

  it("registra y recupera una política por resourceType", () => {
    registerRetentionPolicy({ resourceType: "invoices", retentionMs: 1000, onExpire: "anonymize" });
    expect(hasRetentionPolicy("invoices")).toBe(true);
    expect(getRetentionPolicy("invoices")).toEqual({ resourceType: "invoices", retentionMs: 1000, onExpire: "anonymize" });
  });

  it("getRetentionPolicy() de un resourceType no registrado devuelve undefined", () => {
    expect(getRetentionPolicy("nope")).toBeUndefined();
  });

  it("falla fuerte ante doble-registro del mismo resourceType", () => {
    registerRetentionPolicy({ resourceType: "invoices", retentionMs: 1000, onExpire: "delete" });
    expect(() => registerRetentionPolicy({ resourceType: "invoices", retentionMs: 2000, onExpire: "delete" })).toThrow(
      /Ya existe una política de retención/
    );
  });

  it("listRetentionPolicies() devuelve todas las políticas registradas", () => {
    registerRetentionPolicy({ resourceType: "invoices", retentionMs: 1000, onExpire: "delete" });
    registerRetentionPolicy({ resourceType: "tickets", retentionMs: 2000, onExpire: "anonymize" });
    expect(listRetentionPolicies().map((p) => p.resourceType).sort()).toEqual(["invoices", "tickets"]);
  });
});
