import { defineConfig } from "tsup";

/**
 * Dos entry points, deliberadamente:
 *
 * - `index`: el núcleo (registry de plantillas, adapters, `createNotificationService`,
 *   retry/idempotencia, `Result<T>` propio). NO importa "next" en ningún punto del
 *   grafo — pensado para correr también fuera de una app Next.js (worker de cola,
 *   cron, script). Ver README §"Decisiones y supuestos" (núcleo agnóstico de Next).
 * - `security/index`: el wrapper opcional que envuelve `authedAction()` de
 *   `@modulos/security-core` para exponer el envío como Server Action autorizada.
 *   Este SÍ arrastra "next"/"server-only" transitivamente (vía security-core), y por
 *   eso vive en un entry aparte: importar solo `@modulos/notifications` nunca debe
 *   forzar esa dependencia en un consumidor que no la necesita.
 *
 * A diferencia de `security-core` (que particiona CADA módulo en su propio entry),
 * acá el registry de plantillas (`templates/registry.ts`, un `Map` singleton) solo
 * se referencia desde `index.ts` — nunca desde `security/index.ts` — así que los
 * dos bundles nunca necesitan compartir ese singleton entre sí y no se repite el
 * hallazgo documentado en `@modulos/crud-kit` (singleton duplicado entre dos
 * entry points de un mismo `Map`, con `splitting: false`).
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
