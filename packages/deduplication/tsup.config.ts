import { defineConfig } from "tsup";

/**
 * Tres entry points, mismo criterio de partición que `@modulos/scheduling` /
 * `@modulos/notifications`: separar por costo de dependencias transitivas,
 * no por conveniencia de carpetas.
 *
 * - `index`: núcleo de dominio (tipos, `Result<T>` propio, normalización,
 *   similitud, blocking, matching, merge). NO importa "next" en ningún punto
 *   del grafo — el scan/scoring de duplicados debe poder correr desde un
 *   worker/cron/job batch nocturno, no solo dentro de una Server Action.
 * - `visibility/index`: resolución de scope de visibilidad de sugerencias de
 *   duplicados (own/team/all), igual que `@modulos/scheduling/visibility`.
 *   Importa `Subject`/`can()` de `@modulos/security-core` (el tipo vía
 *   `import type`, costo de runtime cero).
 * - `security/index`: wrapper opcional sobre `authedAction()` de
 *   `@modulos/security-core` para exponer scan/review/merge como Server
 *   Actions autorizadas. Este SÍ arrastra "next"/"server-only"
 *   transitivamente.
 */
export default defineConfig({
  entry: {
    index: "src/index.ts",
    "visibility/index": "src/visibility/index.ts",
    "security/index": "src/security/index.ts",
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
  external: ["next", "next/headers", "next/navigation", "@modulos/security-core", "zod", "server-only"],
});
