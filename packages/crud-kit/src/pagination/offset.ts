export type PageSizeOptions = { default: number; max: number };

/**
 * Clampea `page` a un entero >= 1. Un valor ausente, no-finito o inválido
 * cae a 1 en vez de propagar un error — la validación "dura" (rechazo de
 * tipos no numéricos) ya la hizo Zod antes de llegar acá; esto es
 * saneamiento defensivo de los bordes numéricos que Zod con `.coerce`
 * puede dejar pasar (ej. `Infinity`, `NaN` de un `coerce.number()`).
 */
export function clampPage(page: number | undefined): number {
  if (page === undefined || !Number.isFinite(page) || page < 1) {
    return 1;
  }
  return Math.floor(page);
}

/**
 * Clampea `pageSize` entre 1 y `opts.max`. `opts.max` es un TOPE DURO: ni
 * siquiera un cliente que pida `pageSize: 999999` puede forzar un `OFFSET`
 * gigante — se satura en `opts.max` (default 100), no se rechaza con
 * error, para no romper UIs que simplemente piden "lo más grande posible".
 */
export function clampPageSize(pageSize: number | undefined, opts: PageSizeOptions): number {
  const value = pageSize === undefined || !Number.isFinite(pageSize) || pageSize < 1
    ? opts.default
    : Math.floor(pageSize);
  return Math.min(value, opts.max);
}

export function offsetRange(page: number, pageSize: number): { from: number; to: number } {
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  return { from, to };
}
