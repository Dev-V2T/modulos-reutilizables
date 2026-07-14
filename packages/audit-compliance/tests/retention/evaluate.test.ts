import { describe, expect, it } from "vitest";
import { evaluateRetention } from "../../src/retention/evaluate.js";
import type { RetentionPolicy, RetentionRecordRef } from "../../src/retention/types.js";

const policy: RetentionPolicy = {
  resourceType: "support_tickets",
  retentionMs: 30 * 24 * 60 * 60 * 1000, // 30 días
  onExpire: "delete",
};

const now = new Date("2026-07-14T00:00:00.000Z");

function daysAgo(days: number): string {
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
}

describe("evaluateRetention()", () => {
  it("marca como 'due' un registro más viejo que la ventana de retención", () => {
    const record: RetentionRecordRef = { id: "1", resourceType: "support_tickets", referenceDate: daysAgo(31) };
    const result = evaluateRetention([record], policy, now);
    expect(result.due).toEqual([record]);
    expect(result.kept).toHaveLength(0);
  });

  it("conserva ('not_due') un registro más nuevo que la ventana de retención", () => {
    const record: RetentionRecordRef = { id: "1", resourceType: "support_tickets", referenceDate: daysAgo(10) };
    const result = evaluateRetention([record], policy, now);
    expect(result.due).toHaveLength(0);
    expect(result.kept).toEqual([{ record, reason: "not_due" }]);
  });

  it("un registro exactamente en el límite (ageMs === retentionMs) se considera vencido", () => {
    const record: RetentionRecordRef = { id: "1", resourceType: "support_tickets", referenceDate: daysAgo(30) };
    const result = evaluateRetention([record], policy, now);
    expect(result.due).toEqual([record]);
  });

  it("legalHold: true SIEMPRE se conserva, aunque el registro esté vencido hace mucho", () => {
    const record: RetentionRecordRef = {
      id: "1",
      resourceType: "support_tickets",
      referenceDate: daysAgo(365),
      legalHold: true,
    };
    const result = evaluateRetention([record], policy, now);
    expect(result.due).toHaveLength(0);
    expect(result.kept).toEqual([{ record, reason: "legal_hold" }]);
  });

  it("una referenceDate inválida se conserva por seguridad (fail-safe, no fail-open)", () => {
    const record: RetentionRecordRef = { id: "1", resourceType: "support_tickets", referenceDate: "no-es-una-fecha" };
    const result = evaluateRetention([record], policy, now);
    expect(result.due).toHaveLength(0);
    expect(result.kept).toEqual([{ record, reason: "invalid_reference_date" }]);
  });

  it("evalúa cada registro de una lista de forma independiente", () => {
    const vencido: RetentionRecordRef = { id: "vencido", resourceType: "support_tickets", referenceDate: daysAgo(40) };
    const vigente: RetentionRecordRef = { id: "vigente", resourceType: "support_tickets", referenceDate: daysAgo(5) };
    const conHold: RetentionRecordRef = {
      id: "con-hold",
      resourceType: "support_tickets",
      referenceDate: daysAgo(40),
      legalHold: true,
    };

    const result = evaluateRetention([vencido, vigente, conHold], policy, now);

    expect(result.due.map((r) => r.id)).toEqual(["vencido"]);
    expect(result.kept.map((k) => k.record.id).sort()).toEqual(["con-hold", "vigente"]);
  });

  it("lista vacía de entrada produce resultado vacío, sin lanzar", () => {
    const result = evaluateRetention([], policy, now);
    expect(result.due).toEqual([]);
    expect(result.kept).toEqual([]);
  });
});
