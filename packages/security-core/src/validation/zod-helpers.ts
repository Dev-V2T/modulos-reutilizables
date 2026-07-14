import { z, type ZodRawShape, type ZodType } from "zod";
import { err, ok, type Result } from "../actions/result.js";

/**
 * z.strictObject ya existe como shorthand en Zod 4; este helper queda como
 * punto único de referencia en el paquete para que el equipo no tenga que
 * recordar si usar `.strict()` o `strictObject` en cada archivo. Sin
 * validación explícita `.strict()` en cada schema, cualquier Server Action
 * es un endpoint HTTP que acepta cualquier payload adicional (mass-assignment).
 */
export function strictObject<T extends ZodRawShape>(shape: T) {
  return z.strictObject(shape);
}

export const uuidSchema = z.uuid({ message: "Identificador inválido." });

export const paginationSchema = z.strictObject({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export type Pagination = z.infer<typeof paginationSchema>;

/**
 * Adapta un ZodType a Result<T>, para usar validación fuera del borde de
 * authedAction() (ej. validar un query param suelto) sin reimplementar el
 * mapeo de issues a fieldErrors en cada lugar del código consumidor.
 */
export function safeParseToResult<T>(schema: ZodType<T>, rawInput: unknown): Result<T> {
  const parsed = schema.safeParse(rawInput);
  if (parsed.success) {
    return ok(parsed.data);
  }

  const fieldErrors: Record<string, string[]> = {};
  for (const issue of parsed.error.issues) {
    const key = issue.path.join(".") || "_root";
    (fieldErrors[key] ??= []).push(issue.message);
  }

  return err("VALIDATION_ERROR", "Los datos enviados no son válidos.", fieldErrors);
}
