import { defineConfig } from "tsup";

/**
 * Dos entry points, deliberadamente (mismo patrón que @modulos/notifications):
 *
 * - `index`: el núcleo (consentimientos, retención, exportación/borrado de
 *   datos personales). NO importa "next" en ningún punto del grafo — corre
 *   igual de bien en un worker/cron/script como en una Server Action. Ver
 *   README §"Decisiones y supuestos".
 * - `security/index`: los wrappers opcionales que envuelven `authedAction()`
 *   de `@modulos/security-core` para exponer consentimiento/exportación/
 *   borrado como Server Actions autorizadas por usuario. Este SÍ arrastra
 *   "next"/"server-only" transitivamente (vía security-core), y por eso vive
 *   en un entry aparte.
 *
 * Ningún módulo de este paquete usa un `Map` singleton a nivel de módulo
 * (a diferencia del registry de plantillas de `notifications` o el registry
 * de políticas de `security-core`) salvo `retention/policy-registry.ts`, que
 * SOLO se referencia desde `index.ts` — nunca desde `security/index.ts` — así
 * que los dos bundles nunca podrían desincronizar ese registry entre sí (ver
 * hallazgo documentado en `@modulos/crud-kit`/`@modulos/notifications`).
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
