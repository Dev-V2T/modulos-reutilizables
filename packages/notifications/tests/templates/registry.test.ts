import { describe, expect, it, beforeEach } from "vitest";
import { z } from "zod";
import {
  registerTemplate,
  getTemplate,
  listTemplateIds,
  resetTemplateRegistry,
} from "../../src/templates/registry.js";

describe("templates/registry", () => {
  beforeEach(() => {
    resetTemplateRegistry();
  });

  it("registra y recupera una plantilla por id", () => {
    registerTemplate({
      id: "bienvenida-email",
      channel: "email",
      schema: z.strictObject({ nombre: z.string() }),
      render: (data) => ({ subject: `Hola ${data.nombre}`, html: `<p>Hola ${data.nombre}</p>` }),
    });

    const template = getTemplate("bienvenida-email");
    expect(template).toBeDefined();
    expect(template?.channel).toBe("email");
    expect(listTemplateIds()).toEqual(["bienvenida-email"]);
  });

  it("devuelve undefined para un id no registrado", () => {
    expect(getTemplate("no-existe")).toBeUndefined();
  });

  it("lanza al registrar dos veces el mismo id", () => {
    registerTemplate({
      id: "duplicada",
      channel: "sms",
      schema: z.strictObject({}),
      render: () => ({ text: "hola" }),
    });

    expect(() =>
      registerTemplate({
        id: "duplicada",
        channel: "sms",
        schema: z.strictObject({}),
        render: () => ({ text: "hola de nuevo" }),
      })
    ).toThrow(/Ya existe una plantilla registrada/);
  });

  it("lanza si el id está vacío", () => {
    expect(() =>
      registerTemplate({
        id: "",
        channel: "email",
        schema: z.strictObject({}),
        render: () => ({ subject: "x", html: "x" }),
      })
    ).toThrow(/no puede estar vacío/);
  });

  it("resetTemplateRegistry() limpia el registry entre tests", () => {
    registerTemplate({
      id: "temporal",
      channel: "push",
      schema: z.strictObject({}),
      render: () => ({ title: "t", body: "b" }),
    });
    expect(listTemplateIds()).toEqual(["temporal"]);

    resetTemplateRegistry();
    expect(listTemplateIds()).toEqual([]);
  });
});
