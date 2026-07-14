import { beforeEach, describe, expect, it, vi } from "vitest";

// `createCrudResource` importa `authedAction` de `@modulos/security-core`,
// que a su vez importa `next/headers` (origin check) y `next/navigation`
// (unstable_rethrow) a nivel de módulo. Se mockean acá exactamente igual
// que en la propia test suite de security-core, para poder testear la
// lógica de crud-kit sin un runtime de Next.js real.
vi.mock("next/headers", () => ({
  headers: async () =>
    new Map<string, string>([
      ["origin", "https://app.example.com"],
      ["host", "app.example.com"],
    ]),
}));

vi.mock("next/navigation", () => ({
  unstable_rethrow: (e: unknown) => {
    if (e instanceof Error && e.message === "__NEXT_REDIRECT__") {
      throw e;
    }
  },
}));

import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { registerPolicy, type Subject } from "@modulos/security-core";
import { createCrudResource } from "../src/crud-resource.js";
import { decodeCursor } from "../src/pagination/cursor.js";
import { createFakeSupabase, type Row } from "./fixtures/fake-supabase.js";
import {
  createInMemoryAuditSink,
  resetPolicyRegistry,
  subjectWithPermissions,
} from "./fixtures/fake-security-core.js";
import type { SortPreset, SupabaseQueryBuilder } from "../src/types.js";

const createClienteSchema = z.strictObject({
  nombre: z.string().min(1),
  empresa_propietaria_id: z.string(),
});
const updateClienteSchema = z.strictObject({
  id: z.string().min(1),
  nombre: z.string().min(1).optional(),
});
const filterClienteSchema = z.strictObject({ nombre: z.string().optional() });
const idSchema = z.strictObject({ id: z.string().min(1) });

const sortPresets: Record<string, SortPreset> = {
  recientes: { column: "created_at", dir: "desc", cursorKey: ["created_at", "id"] },
  nombre_asc: { column: "nombre", dir: "asc", cursorKey: ["nombre", "id"] },
};

type ClienteResource = { id: string; empresa_propietaria_id: string };
type ClienteDto = {
  id: string;
  nombre: string;
  empresa_propietaria_id: string;
  created_at: string;
};

function setup(opts: { seed?: Row[]; withPolicy?: boolean; resource?: string } = {}) {
  // Cada test que registra una PolicyFn usa un `resource` (namespace de
  // permisos) ÚNICO — `registerPolicy()` falla fuerte ante un doble
  // registro para la MISMA acción (ver security-core/authz/registry.ts), y
  // el registry es un singleton global del proceso. Namespaces únicos por
  // test hacen que la limpieza entre tests (`resetPolicyRegistry`) sea
  // defensiva en vez de una dependencia dura del orden de ejecución.
  const resourceName = opts.resource ?? "cliente";
  const supabase = createFakeSupabase({ clientes: opts.seed ?? [] });
  const auditSink = createInMemoryAuditSink();
  let currentSubject: Subject | null = null;

  if (opts.withPolicy) {
    registerPolicy<ClienteResource | undefined>(`${resourceName}:update`, (subject, _action, resource) => {
      if (resource === undefined) return true; // list: RLS es el límite real de datos
      const tenant = subject.roles.find((r) => r.startsWith("tenant:"))?.slice("tenant:".length);
      return resource.empresa_propietaria_id === tenant;
    });
  }

  const crud = createCrudResource<
    z.infer<typeof createClienteSchema>,
    z.infer<typeof updateClienteSchema>,
    ClienteDto,
    ClienteResource,
    z.infer<typeof filterClienteSchema>
  >({
    resource: resourceName,
    table: "clientes",
    dto: ["id", "nombre", "empresa_propietaria_id", "created_at"],
    resourceColumns: ["id", "empresa_propietaria_id"],
    schemas: {
      create: createClienteSchema,
      update: updateClienteSchema,
      filter: filterClienteSchema,
      id: idSchema,
    },
    sortPresets,
    defaultSort: "recientes",
    getSupabase: async () => supabase as unknown as SupabaseClient,
    loadResource: async (id, ctx) => {
      const { data } = await ctx.supabase
        .from("clientes")
        .select("id,empresa_propietaria_id")
        .eq("id", id)
        .maybeSingle();
      return (data ?? undefined) as ClienteResource | undefined;
    },
    applyFilter: (qb, filter) => (filter.nombre ? qb.ilike("nombre", `%${filter.nombre}%`) : qb),
    deps: {
      getCurrentUser: async () => currentSubject,
      auditSink: auditSink.sink,
    },
  });

  return {
    crud,
    supabase,
    auditSink,
    setSubject: (s: Subject | null) => {
      currentSubject = s;
    },
  };
}

// Defensivo, no la única línea de defensa: cada test que registra una
// PolicyFn usa además un `resource` único (ver `setup()`), porque el
// registry de policies es un singleton de MÓDULO — cuando
// `@modulos/security-core` se consume ya compilado (`dist/`, con cada
// entry point de `tsup` bundleado por separado, `splitting: false`),
// `@modulos/security-core/testing` y `@modulos/security-core` pueden
// terminar resolviendo a bundles distintos que NO comparten la misma
// instancia interna del registry — en ese caso `resetPolicyRegistry()` no
// alcanza a limpiar lo que `registerPolicy()`/`can()` efectivamente usan.
// Los `resource` únicos por test hacen que la suite sea correcta con
// independencia de si ese reset efectivamente comparte instancia o no.
beforeEach(() => {
  resetPolicyRegistry();
});

describe("createCrudResource() — configuración inválida (falla en construcción)", () => {
  it("rechaza dto vacío o con '*'", () => {
    const base = {
      resource: "x",
      table: "xs",
      resourceColumns: ["id"],
      schemas: { create: z.strictObject({}), update: z.strictObject({ id: z.string() }) },
      sortPresets,
      defaultSort: "recientes",
      getSupabase: async () => createFakeSupabase() as unknown as SupabaseClient,
      loadResource: async () => undefined,
    };
    expect(() => createCrudResource({ ...base, dto: [] })).toThrow(/no puede estar vacío/);
    expect(() => createCrudResource({ ...base, dto: ["*"] })).toThrow(/no puede incluir/);
  });

  it("rechaza sortPresets vacío o defaultSort ausente de sortPresets", () => {
    const base = {
      resource: "x",
      table: "xs",
      dto: ["id"],
      resourceColumns: ["id"],
      schemas: { create: z.strictObject({}), update: z.strictObject({ id: z.string() }) },
      getSupabase: async () => createFakeSupabase() as unknown as SupabaseClient,
      loadResource: async () => undefined,
    };
    expect(() => createCrudResource({ ...base, sortPresets: {}, defaultSort: "a" })).toThrow(
      /no puede estar vacío/
    );
    expect(() => createCrudResource({ ...base, sortPresets, defaultSort: "no-existe" })).toThrow(
      /no está presente/
    );
  });

  it("rechaza applyFilter sin schemas.filter, y schemas.filter sin applyFilter", () => {
    const base = {
      resource: "x",
      table: "xs",
      dto: ["id"],
      resourceColumns: ["id"],
      schemas: { create: z.strictObject({}), update: z.strictObject({ id: z.string() }) },
      sortPresets,
      defaultSort: "recientes",
      getSupabase: async () => createFakeSupabase() as unknown as SupabaseClient,
      loadResource: async () => undefined,
    };
    expect(() =>
      createCrudResource({ ...base, applyFilter: (qb: SupabaseQueryBuilder) => qb })
    ).toThrow(/applyFilter.*sin.*schemas\.filter/s);
    expect(() =>
      createCrudResource({ ...base, schemas: { ...base.schemas, filter: z.strictObject({}) } })
    ).toThrow(/schemas\.filter.*sin.*applyFilter/s);
  });
});

describe("create()", () => {
  it("rechaza mass-assignment: un campo no declarado en el schema produce VALIDATION_ERROR", async () => {
    const { crud, setSubject } = setup();
    setSubject(subjectWithPermissions("cliente", ["create"]));

    const result = await crud.create({
      nombre: "Acme",
      empresa_propietaria_id: "t1",
      estado: "activo", // campo gobernado por la BD, NO declarado en el schema
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("VALIDATION_ERROR");
  });

  it("deniega sin el permiso 'cliente:create' (FORBIDDEN)", async () => {
    const { crud, setSubject } = setup();
    setSubject(subjectWithPermissions("cliente", [])); // sin permisos

    const result = await crud.create({ nombre: "Acme", empresa_propietaria_id: "t1" });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("FORBIDDEN");
  });

  it("crea y devuelve solo las columnas del dto", async () => {
    const { crud, setSubject } = setup();
    setSubject(subjectWithPermissions("cliente", ["create"]));

    const result = await crud.create({ nombre: "Acme", empresa_propietaria_id: "t1" });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(Object.keys(result.data).sort()).toEqual(
        ["created_at", "empresa_propietaria_id", "id", "nombre"].sort()
      );
    }
  });

  it("audita la operación de forma no-bloqueante", async () => {
    const { crud, setSubject, auditSink } = setup();
    setSubject(subjectWithPermissions("cliente", ["create"]));

    await crud.create({ nombre: "Acme", empresa_propietaria_id: "t1" });

    expect(auditSink.entries).toHaveLength(1);
    expect(auditSink.entries[0]?.action).toBe("cliente:create");
  });
});

describe("get()", () => {
  it("nunca expone columnas fuera del dto (ej. un campo interno de la fila)", async () => {
    const { crud, setSubject } = setup({
      seed: [
        {
          id: "c1",
          nombre: "Acme",
          empresa_propietaria_id: "t1",
          created_at: "2026-01-01",
          secreto_interno: "no-debe-viajar-al-cliente",
        },
      ],
    });
    setSubject(subjectWithPermissions("cliente", ["read"]));

    const result = await crud.get({ id: "c1" });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).not.toHaveProperty("secreto_interno");
      expect(Object.keys(result.data).sort()).toEqual(
        ["created_at", "empresa_propietaria_id", "id", "nombre"].sort()
      );
    }
  });

  it("devuelve NOT_FOUND si el id no existe (loadResource resuelve undefined)", async () => {
    const { crud, setSubject } = setup();
    setSubject(subjectWithPermissions("cliente", ["read"]));

    const result = await crud.get({ id: "no-existe" });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("NOT_FOUND");
  });
});

describe("update() — ABAC vía loadResource + PolicyFn del módulo", () => {
  it("permite actualizar un recurso del propio tenant", async () => {
    const resource = "cliente-tenant-ok";
    const { crud, setSubject } = setup({
      resource,
      withPolicy: true,
      seed: [{ id: "c1", nombre: "Acme", empresa_propietaria_id: "t1", created_at: "2026-01-01" }],
    });
    setSubject(subjectWithPermissions(resource, ["update"], { roles: ["tenant:t1"] }));

    const result = await crud.update({ id: "c1", nombre: "Acme Renombrada" });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.nombre).toBe("Acme Renombrada");
  });

  it("deniega (FORBIDDEN) actualizar un recurso de otro tenant, aunque el subject tenga el permiso plano", async () => {
    const resource = "cliente-tenant-mismatch";
    const { crud, setSubject } = setup({
      resource,
      withPolicy: true,
      seed: [{ id: "c1", nombre: "Acme", empresa_propietaria_id: "t2", created_at: "2026-01-01" }],
    });
    setSubject(subjectWithPermissions(resource, ["update"], { roles: ["tenant:t1"] }));

    const result = await crud.update({ id: "c1", nombre: "Hackeado" });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("FORBIDDEN");
  });

  it("rechaza mass-assignment en update (campo no declarado)", async () => {
    const { crud, setSubject } = setup({
      seed: [{ id: "c1", nombre: "Acme", empresa_propietaria_id: "t1", created_at: "2026-01-01" }],
    });
    setSubject(subjectWithPermissions("cliente", ["update"]));

    const result = await crud.update({ id: "c1", empresa_propietaria_id: "otra-empresa" });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("VALIDATION_ERROR");
  });

  it("nunca reporta éxito fantasma: si la fila desaparece entre loadResource y el update, responde NOT_FOUND", async () => {
    const supabase = createFakeSupabase({
      clientes: [{ id: "c1", nombre: "Acme", empresa_propietaria_id: "t1", created_at: "2026-01-01" }],
    });
    const auditSink = createInMemoryAuditSink();
    let currentSubject: Subject | null = subjectWithPermissions("cliente", ["update"]);

    const crud = createCrudResource<
      z.infer<typeof createClienteSchema>,
      z.infer<typeof updateClienteSchema>,
      ClienteDto,
      ClienteResource,
      z.infer<typeof filterClienteSchema>
    >({
      resource: "cliente",
      table: "clientes",
      dto: ["id", "nombre", "empresa_propietaria_id", "created_at"],
      resourceColumns: ["id", "empresa_propietaria_id"],
      schemas: { create: createClienteSchema, update: updateClienteSchema, id: idSchema },
      sortPresets,
      defaultSort: "recientes",
      getSupabase: async () => supabase as unknown as SupabaseClient,
      loadResource: async (id, ctx) => {
        const { data } = await ctx.supabase
          .from("clientes")
          .select("id,empresa_propietaria_id")
          .eq("id", id)
          .maybeSingle();
        // Simula una fila borrada por otro proceso justo después de pasar
        // el chequeo ABAC pero antes de que el handler ejecute el UPDATE.
        if (data) {
          await ctx.supabase.from("clientes").delete().eq("id", id);
        }
        return (data ?? undefined) as ClienteResource | undefined;
      },
      deps: { getCurrentUser: async () => currentSubject, auditSink: auditSink.sink },
    });

    const result = await crud.update({ id: "c1", nombre: "Nuevo nombre" });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("NOT_FOUND");
  });
});

describe("remove()", () => {
  it("borra y devuelve { id }", async () => {
    const { crud, supabase, setSubject } = setup({
      seed: [{ id: "c1", nombre: "Acme", empresa_propietaria_id: "t1", created_at: "2026-01-01" }],
    });
    setSubject(subjectWithPermissions("cliente", ["delete"]));

    const result = await crud.remove({ id: "c1" });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data).toEqual({ id: "c1" });
    expect(supabase._tables.clientes).toHaveLength(0);
  });

  it("devuelve NOT_FOUND si el id no existe", async () => {
    const { crud, setSubject } = setup();
    setSubject(subjectWithPermissions("cliente", ["delete"]));

    const result = await crud.remove({ id: "no-existe" });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("NOT_FOUND");
  });
});

describe("list()", () => {
  const seed: Row[] = [
    { id: "1", nombre: "Beta", empresa_propietaria_id: "t1", created_at: "2026-01-05" },
    { id: "2", nombre: "Alfa", empresa_propietaria_id: "t1", created_at: "2026-01-04" },
    { id: "3", nombre: "Gamma", empresa_propietaria_id: "t1", created_at: "2026-01-03" },
    { id: "4", nombre: "Delta", empresa_propietaria_id: "t1", created_at: "2026-01-02" },
    { id: "5", nombre: "Epsilon", empresa_propietaria_id: "t1", created_at: "2026-01-01" },
  ];

  it("pagina por offset y devuelve total/page/pageSize", async () => {
    const { crud, setSubject } = setup({ seed });
    setSubject(subjectWithPermissions("cliente", ["read"]));

    const result = await crud.list({ pagination: { mode: "offset", page: 1, pageSize: 2 } });

    expect(result.ok).toBe(true);
    if (result.ok && "total" in result.data) {
      expect(result.data.total).toBe(5);
      expect(result.data.page).toBe(1);
      expect(result.data.pageSize).toBe(2);
      expect(result.data.items.map((i) => i.id)).toEqual(["1", "2"]); // orden default: recientes (desc)
    }
  });

  it("recorre TODAS las filas por cursor sin duplicados ni saltos", async () => {
    const { crud, setSubject } = setup({ seed });
    setSubject(subjectWithPermissions("cliente", ["read"]));

    const seenIds: string[] = [];
    let cursor: string | undefined;
    let guard = 0;

    do {
      const result = await crud.list({
        pagination: { mode: "cursor", cursor, limit: 2 },
      });
      expect(result.ok).toBe(true);
      if (!result.ok || "total" in result.data) throw new Error("esperaba CursorPage");
      seenIds.push(...result.data.items.map((i) => i.id));
      cursor = result.data.nextCursor ?? undefined;
      guard += 1;
      if (guard > 10) throw new Error("posible loop infinito");
    } while (cursor);

    expect(seenIds).toEqual(["1", "2", "3", "4", "5"]); // orden default: recientes (desc), sin duplicados
  });

  it("aplica el filtro tipado del módulo (ilike sobre nombre)", async () => {
    const { crud, setSubject } = setup({ seed });
    setSubject(subjectWithPermissions("cliente", ["read"]));

    const result = await crud.list({
      filter: { nombre: "alf" },
      pagination: { mode: "offset", page: 1, pageSize: 10 },
    });

    expect(result.ok).toBe(true);
    if (result.ok && "total" in result.data) {
      expect(result.data.items.map((i) => i.nombre)).toEqual(["Alfa"]);
    }
  });

  it("respeta un preset de orden alternativo (nombre_asc)", async () => {
    const { crud, setSubject } = setup({ seed });
    setSubject(subjectWithPermissions("cliente", ["read"]));

    const result = await crud.list({
      sort: "nombre_asc",
      pagination: { mode: "offset", page: 1, pageSize: 10 },
    });

    expect(result.ok).toBe(true);
    if (result.ok && "total" in result.data) {
      expect(result.data.items.map((i) => i.nombre)).toEqual([
        "Alfa",
        "Beta",
        "Delta",
        "Epsilon",
        "Gamma",
      ]);
    }
  });

  it("rechaza una key de orden que no es un preset declarado (VALIDATION_ERROR, nunca una columna cruda)", async () => {
    const { crud, setSubject } = setup({ seed });
    setSubject(subjectWithPermissions("cliente", ["read"]));

    const result = await crud.list({
      sort: "created_at", // nombre de columna, no una key de sortPresets
      pagination: { mode: "offset", page: 1, pageSize: 10 },
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("VALIDATION_ERROR");
  });

  it("rechaza un cursor malformado con VALIDATION_ERROR", async () => {
    const { crud, setSubject } = setup({ seed });
    setSubject(subjectWithPermissions("cliente", ["read"]));

    const result = await crud.list({
      pagination: { mode: "cursor", cursor: "esto-no-es-un-cursor-valido" },
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("VALIDATION_ERROR");
  });

  it("deniega sin el permiso 'cliente:read' (FORBIDDEN)", async () => {
    const { crud, setSubject } = setup({ seed });
    setSubject(subjectWithPermissions("cliente", []));

    const result = await crud.list({ pagination: { mode: "offset" } });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("FORBIDDEN");
  });

  it("rechaza mass-assignment / campos no declarados en el input de list", async () => {
    const { crud, setSubject } = setup({ seed });
    setSubject(subjectWithPermissions("cliente", ["read"]));

    // `list(raw: unknown)` acepta cualquier valor a nivel de tipos — la
    // validación real ocurre en runtime, vía el `z.strictObject` del
    // schema de input armado por el factory (rechaza keys no declaradas).
    const result = await crud.list({
      pagination: { mode: "offset" },
      campoNoDeclarado: "x",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("VALIDATION_ERROR");
  });
});

describe("decodeCursor() integrado con list()", () => {
  it("el nextCursor emitido por list() es un cursor válido y decodificable", async () => {
    const seed: Row[] = [
      { id: "1", nombre: "Beta", empresa_propietaria_id: "t1", created_at: "2026-01-02" },
      { id: "2", nombre: "Alfa", empresa_propietaria_id: "t1", created_at: "2026-01-01" },
    ];
    const { crud, setSubject } = setup({ seed });
    setSubject(subjectWithPermissions("cliente", ["read"]));

    const result = await crud.list({ pagination: { mode: "cursor", limit: 1 } });
    expect(result.ok).toBe(true);
    if (result.ok && "nextCursor" in result.data && result.data.nextCursor) {
      const decoded = decodeCursor(result.data.nextCursor);
      expect(decoded).toEqual(["2026-01-02", "1"]);
    } else {
      throw new Error("esperaba un nextCursor");
    }
  });
});
