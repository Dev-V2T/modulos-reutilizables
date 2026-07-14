import { defineConfig } from "tsup";

/**
 * Tres entry points, mismo criterio que `@modulos/reports-export`/
 * `@modulos/notifications`:
 *
 * - `index`: el núcleo (tipos, registry, resolución de scope/período,
 *   comparación de tendencia, cache en memoria, `computeKpi()`). NO importa
 *   "next" ni "@supabase/supabase-js" en ningún punto del grafo — corre
 *   igual de bien en una Server Action, un Route Handler, un cron o un
 *   script de un solo uso, siempre que se le inyecte un `KpiDataProvider`.
 * - `security/index`: wrapper opcional que envuelve `authedAction()` de
 *   `@modulos/security-core` para exponer `computeKpi()` como Server Action
 *   autorizada + auditada. Arrastra "next"/"server-only".
 * - `realtime/index`: wrapper opcional sobre `@supabase/supabase-js` para
 *   suscribirse a refrescos de KPIs vía Realtime (ver README). Ninguno de
 *   los otros dos entry points depende de este.
 */
export default defineConfig({
  entry: {
    index: "src/index.ts",
    "security/index": "src/security/index.ts",
    "realtime/index": "src/realtime/index.ts",
    "testing/index": "src/testing/index.ts",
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
    "@supabase/supabase-js",
    "zod",
    "server-only",
  ],
});
