import { defineConfig } from "tsup";

/**
 * Dos entry points, mismo criterio que `@modulos/reports-export` y
 * `@modulos/notifications`:
 *
 * - `index`: el núcleo (parsing/validación de CSV, mapeo de columnas,
 *   reporte de errores, writer de export). NO importa "next" ni
 *   "@modulos/security-core" en ningún punto del grafo — corre igual de
 *   bien en una Server Action ya autorizada por su cuenta, un worker de
 *   cola, un cron o un script de un solo uso.
 * - `security/index`: wrapper opcional que envuelve `authedAction()` de
 *   `@modulos/security-core` para exponer validar/confirmar un import y
 *   generar un export como Server Actions autorizadas + auditadas. Este SÍ
 *   arrastra "next"/"server-only" transitivamente, y por eso vive en un
 *   entry aparte — importar solo `@modulos/import-export` nunca debe forzar
 *   esa dependencia en un consumidor que solo quiere las funciones puras
 *   del núcleo desde código de servidor ya autorizado por su cuenta.
 */
export default defineConfig({
  entry: {
    index: "src/index.ts",
    "security/index": "src/security/index.ts",
  },
  format: ["esm"],
  dts: true,
  sourcemap: true,
  clean: true,
  splitting: false,
  treeshake: true,
  target: "es2022",
  outDir: "dist",
  external: [
    "next",
    "next/headers",
    "next/navigation",
    "@modulos/security-core",
    "@supabase/ssr",
    "@supabase/supabase-js",
    "zod",
    "server-only",
  ],
});
