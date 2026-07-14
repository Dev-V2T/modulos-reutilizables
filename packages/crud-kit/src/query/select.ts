/**
 * Arma el string de `select()` a partir de columnas EXPLÍCITAS. Es la
 * ÚNICA función del paquete que produce un string de select, y es la razón
 * por la que no existe ningún code path en crud-kit que use `'*'`: se
 * valida acá, en construcción del recurso (falla rápido, antes de servir
 * ningún request), no en cada llamada.
 */
export function buildSelect(dto: readonly string[]): string {
  if (dto.length === 0) {
    throw new Error(
      "[crud-kit] `dto` no puede estar vacío: listá explícitamente las columnas a devolver."
    );
  }

  const seen = new Set<string>();
  for (const column of dto) {
    if (typeof column !== "string" || column.trim() === "") {
      throw new Error("[crud-kit] `dto` contiene una columna inválida (vacía o no-string).");
    }
    if (column.includes("*")) {
      throw new Error(
        `[crud-kit] \`dto\` no puede incluir "*" (columna "${column}"): cada columna se lista explícitamente.`
      );
    }
    if (seen.has(column)) {
      throw new Error(`[crud-kit] \`dto\` tiene la columna "${column}" duplicada.`);
    }
    seen.add(column);
  }

  return dto.join(",");
}
