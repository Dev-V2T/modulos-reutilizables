/**
 * Query builder de Supabase FALSO, in-memory, para testear la lógica de
 * `createCrudResource` sin pegarle a una base de datos real. Implementa
 * únicamente el subconjunto de la API que crud-kit efectivamente usa
 * (`select/insert/update/delete/eq/gt/lt/ilike/order/limit/range/
 * single/maybeSingle`, más el conteo `{count:"exact"}`). No pretende ser
 * un mock general de `@supabase/supabase-js`.
 */

export type Row = Record<string, unknown>;

type Filter = (row: Row) => boolean;
type Order = { column: string; ascending: boolean };

type QueryResult = { data: unknown; error: unknown; count?: number };

class FakeQueryBuilder implements PromiseLike<QueryResult> {
  private mode: "select" | "insert" | "update" | "delete" = "select";
  private selectCols: string[] | null = null;
  private countExact = false;
  private filters: Filter[] = [];
  private orders: Order[] = [];
  private limitN: number | undefined;
  private rangeFromTo: { from: number; to: number } | undefined;
  private insertRow: Row | undefined;
  private updatePatch: Row | undefined;

  constructor(
    private readonly tables: Record<string, Row[]>,
    private readonly table: string
  ) {}

  select(cols: string, opts?: { count?: "exact" }): this {
    this.selectCols = cols.split(",").map((c) => c.trim());
    this.countExact = opts?.count === "exact";
    return this;
  }

  insert(row: Row): this {
    this.mode = "insert";
    this.insertRow = row;
    return this;
  }

  update(patch: Row): this {
    this.mode = "update";
    this.updatePatch = patch;
    return this;
  }

  delete(): this {
    this.mode = "delete";
    return this;
  }

  eq(column: string, value: unknown): this {
    this.filters.push((row) => row[column] === value);
    return this;
  }

  gt(column: string, value: unknown): this {
    this.filters.push((row) => compare(row[column], value) > 0);
    return this;
  }

  lt(column: string, value: unknown): this {
    this.filters.push((row) => compare(row[column], value) < 0);
    return this;
  }

  ilike(column: string, pattern: string): this {
    const regex = new RegExp(`^${escapeRegex(pattern).replace(/%/g, ".*")}$`, "i");
    this.filters.push((row) => typeof row[column] === "string" && regex.test(row[column] as string));
    return this;
  }

  order(column: string, opts: { ascending: boolean }): this {
    this.orders.push({ column, ascending: opts.ascending });
    return this;
  }

  limit(n: number): this {
    this.limitN = n;
    return this;
  }

  range(from: number, to: number): this {
    this.rangeFromTo = { from, to };
    return this;
  }

  async single(): Promise<QueryResult> {
    const result = await this.execute();
    if (result.error) return result;
    const rows = result.data as Row[];
    if (rows.length === 0) {
      return { data: null, error: { code: "PGRST116", message: "no rows returned" } };
    }
    return { data: rows[0], error: null };
  }

  async maybeSingle(): Promise<QueryResult> {
    const result = await this.execute();
    if (result.error) return result;
    const rows = result.data as Row[];
    return { data: rows[0] ?? null, error: null };
  }

  then<TResult1 = QueryResult, TResult2 = never>(
    onfulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): PromiseLike<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }

  private project(row: Row): Row {
    if (!this.selectCols) return { ...row };
    const out: Row = {};
    for (const col of this.selectCols) out[col] = row[col];
    return out;
  }

  private async execute(): Promise<QueryResult> {
    const table = this.tables[this.table] ?? (this.tables[this.table] = []);

    if (this.mode === "insert") {
      const row: Row = { ...this.insertRow };
      table.push(row);
      return { data: [this.project(row)], error: null };
    }

    if (this.mode === "update") {
      const matches = table.filter((row) => this.filters.every((f) => f(row)));
      for (const row of matches) Object.assign(row, this.updatePatch);
      return { data: matches.map((row) => this.project(row)), error: null };
    }

    if (this.mode === "delete") {
      const matches = table.filter((row) => this.filters.every((f) => f(row)));
      this.tables[this.table] = table.filter((row) => !matches.includes(row));
      return { data: matches.map((row) => this.project(row)), error: null };
    }

    // select
    let rows = table.filter((row) => this.filters.every((f) => f(row)));
    const count = this.countExact ? rows.length : undefined;

    if (this.orders.length > 0) {
      rows = [...rows].sort((a, b) => {
        for (const { column, ascending } of this.orders) {
          const cmp = compare(a[column], b[column]);
          if (cmp !== 0) return ascending ? cmp : -cmp;
        }
        return 0;
      });
    }

    if (this.rangeFromTo) {
      rows = rows.slice(this.rangeFromTo.from, this.rangeFromTo.to + 1);
    } else if (this.limitN !== undefined) {
      rows = rows.slice(0, this.limitN);
    }

    return { data: rows.map((row) => this.project(row)), error: null, count };
  }
}

function compare(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === null || a === undefined) return -1;
  if (b === null || b === undefined) return 1;
  if ((a as string | number) < (b as string | number)) return -1;
  if ((a as string | number) > (b as string | number)) return 1;
  return 0;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export interface FakeSupabase {
  from(table: string): FakeQueryBuilder;
  _tables: Record<string, Row[]>;
}

/** Crea un cliente Supabase fake, seedeado con filas por tabla. */
export function createFakeSupabase(seed: Record<string, Row[]> = {}): FakeSupabase {
  const tables: Record<string, Row[]> = {};
  for (const [table, rows] of Object.entries(seed)) {
    tables[table] = rows.map((row) => ({ ...row }));
  }
  return {
    from: (table: string) => new FakeQueryBuilder(tables, table),
    _tables: tables,
  };
}
