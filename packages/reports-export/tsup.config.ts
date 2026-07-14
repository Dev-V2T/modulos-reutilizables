import { defineConfig } from "tsup";

/**
 * Dos entry points, deliberadamente (mismo criterio que `@modulos/notifications`):
 *
 * - `index`: el núcleo (definición de columnas, formatters, CSV/Excel/PDF writers,
 *   `exportReport()`). NO importa "next" ni "@modulos/security-core" en ningún
 *   punto del grafo — corre igual de bien en una Server Action, un worker de cola,
 *   un cron o un script de un solo uso. `exceljs`/`pdfkit` son dependencias
 *   reales (no peer) de ESTE paquete, no de la app consumidora.
 * - `security/index`: wrapper opcional que envuelve `authedAction()` de
 *   `@modulos/security-core` para exponer la generación de un reporte como
 *   Server Action autorizada + auditada. Este SÍ arrastra "next"/"server-only"
 *   transitivamente, y por eso vive en un entry aparte — importar solo
 *   `@modulos/reports-export` nunca debe forzar esa dependencia en un
 *   consumidor que solo quiere `exportReport()` desde código de servidor ya
 *   autorizado por su cuenta.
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
    // Dependencias reales (no peer) de ESTE paquete: se listan igual acá,
    // en vez de dejar que tsup las bundlee, por el mismo criterio que
    // `security-core` lista "server-only" pese a ser su propia dependency —
    // evita duplicar código de una librería con estado interno (ej. el
    // registro de fuentes estándar de `pdfkit`) entre los dos entry points
    // de este paquete (`index` y `security/index`).
    "exceljs",
    "pdfkit",
  ],
});
