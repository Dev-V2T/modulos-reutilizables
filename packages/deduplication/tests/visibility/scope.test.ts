import { describe, expect, it } from "vitest";
import { createFakeSubject } from "@modulos/security-core/testing";
import { resolveDuplicateScanScope } from "../../src/visibility/scope.js";
import { createFakeTeamResolver } from "../../src/testing/fakes.js";

const PREFIX = "deduplication.contacts";

describe("resolveDuplicateScanScope", () => {
  it("sin ningún permiso -> scope none (deny-by-default)", async () => {
    const subject = createFakeSubject({ permissions: [] });
    const result = await resolveDuplicateScanScope(subject, { permissionPrefix: PREFIX });
    expect(result).toEqual({ scope: "none" });
  });

  it("solo view.own -> scope own (el vendedor solo ve duplicados dentro de su propia cartera)", async () => {
    const subject = createFakeSubject({ permissions: [`${PREFIX}.view.own`] });
    const result = await resolveDuplicateScanScope(subject, { permissionPrefix: PREFIX });
    expect(result).toEqual({ scope: "own" });
  });

  it("view.team con TeamResolver -> scope team con los ownerIds resueltos (duplicados entre vendedores del equipo)", async () => {
    const subject = createFakeSubject({
      id: "manager-1",
      permissions: [`${PREFIX}.view.own`, `${PREFIX}.view.team`],
    });
    const teamResolver = createFakeTeamResolver({ "manager-1": ["vendedor-a", "vendedor-b"] });
    const result = await resolveDuplicateScanScope(subject, {
      permissionPrefix: PREFIX,
      teamResolver,
    });
    expect(result).toEqual({ scope: "team", ownerIds: ["vendedor-a", "vendedor-b"] });
  });

  it("view.team sin TeamResolver configurado -> lanza (fail closed y ruidoso)", async () => {
    const subject = createFakeSubject({ permissions: [`${PREFIX}.view.team`] });
    await expect(
      resolveDuplicateScanScope(subject, { permissionPrefix: PREFIX })
    ).rejects.toThrow(/TeamResolver/);
  });

  it("view.all tiene prioridad sobre view.team/view.own", async () => {
    const subject = createFakeSubject({
      permissions: [`${PREFIX}.view.own`, `${PREFIX}.view.team`, `${PREFIX}.view.all`],
    });
    const result = await resolveDuplicateScanScope(subject, { permissionPrefix: PREFIX });
    expect(result).toEqual({ scope: "all" });
  });
});
