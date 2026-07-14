import { defineConfig } from "tsup";

/**
 * Seis entry points, mismo criterio que separa `@modulos/scheduling` y
 * `@modulos/security-core`: aislar por costo de dependencias transitivas,
 * no por conveniencia de carpetas.
 *
 * - `index`: núcleo de dominio (tipos, `Result<T>` propio, cálculo de
 *   estado de vencimiento). NO importa "next" en ningún punto del grafo —
 *   corre igual en una Server Action, un worker de cola o un cron externo.
 * - `access/index`: contrato de ACL por documento + factory de `PolicyFn`
 *   para `@modulos/security-core`. Importa `@modulos/security-core/authz`
 *   (tipos en costo cero, `registerPolicy`/`can` en runtime real).
 * - `alerts/index`: cálculo de qué alertas de renovación están vencidas +
 *   la interfaz `AlertDispatcher`. Tampoco importa "next": el disparo real
 *   ocurre en un cron/worker de la app consumidora (mismo patrón que
 *   `reminders/index` de `@modulos/scheduling`).
 * - `versioning/index`: orquestación de versiones inmutables de un
 *   documento (sin conocer Supabase Storage concreto — eso es
 *   `storage/index`).
 * - `storage/index`: composición sobre `@modulos/security-core/storage`
 *   (magic bytes + signed upload URL) para validar el contenido de una
 *   nueva versión antes de subirla.
 * - `security/index`: wrapper opcional que envuelve `authedAction()` de
 *   `@modulos/security-core` para exponer operaciones documentales como
 *   Server Actions autorizadas. Este SÍ arrastra "next"/"server-only"
 *   transitivamente.
 *
 * Ningún singleton se referencia desde más de un entry (mismo hallazgo que
 * documentan `@modulos/notifications` y `@modulos/scheduling` sobre
 * `splitting: false`).
 */
export default defineConfig({
  entry: {
    index: "src/index.ts",
    "access/index": "src/access/index.ts",
    "alerts/index": "src/alerts/index.ts",
    "versioning/index": "src/versioning/index.ts",
    "storage/index": "src/storage/index.ts",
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
