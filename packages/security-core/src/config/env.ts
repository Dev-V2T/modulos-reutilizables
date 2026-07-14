import { z } from "zod";

/**
 * Las 4 variables que security-core necesita siempre. La app consumidora la
 * extiende con `coreEnvSchema.extend({ ... })` para sus propias variables
 * (ej. TURNSTILE_SITE_KEY) — ese conocimiento de producto no pertenece acá.
 *
 * Deliberadamente NO es un z.strictObject(): `source` normalmente es
 * `process.env`, que trae muchas más variables de las declaradas acá; un
 * schema estricto rechazaría el objeto completo por esas variables "extra"
 * legítimas. El modo "strip" (default de z.object) ignora lo no declarado
 * y devuelve únicamente las claves del schema.
 */
export const coreEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url({ message: "NEXT_PUBLIC_SUPABASE_URL debe ser una URL válida." }),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1, "NEXT_PUBLIC_SUPABASE_ANON_KEY es requerida."),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1, "SUPABASE_SERVICE_ROLE_KEY es requerida."),
  NEXT_PUBLIC_SITE_URL: z.url({ message: "NEXT_PUBLIC_SITE_URL debe ser una URL válida." }),
});

export type CoreEnv = z.infer<typeof coreEnvSchema>;

/**
 * Parseo fail-fast: lanza al boot si falta o es inválida alguna variable. No
 * se envuelve en Result (ver documento de diseño §3.3): es una falla de
 * configuración del proceso, no una operación de usuario, y debe ser
 * inmediata y ruidosa — envolverla retrasaría un fallo que tiene que ser
 * imposible de ignorar.
 *
 * El mensaje de error nunca incluye el *valor* de las variables, solo sus
 * nombres, para no filtrar secretos a logs de build/despliegue.
 */
export function parseEnv<T extends z.ZodTypeAny>(
  schema: T,
  source: Record<string, string | undefined> = process.env
): z.infer<T> {
  const result = schema.safeParse(source);
  if (!result.success) {
    const missingOrInvalid = result.error.issues
      .map((issue) => issue.path.join(".") || "(raíz)")
      .join(", ");
    throw new Error(
      `[security-core] Variables de entorno inválidas o faltantes: ${missingOrInvalid}. ` +
        "Revisá .env.example para la lista completa. Los valores nunca se incluyen en este error."
    );
  }
  return result.data;
}
