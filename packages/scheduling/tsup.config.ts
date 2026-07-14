import { defineConfig } from "tsup";

/**
 * Cuatro entry points, deliberadamente (mismo criterio que
 * @modulos/notifications y @modulos/security-core: separar por costo de
 * dependencias transitivas, no por conveniencia de carpetas):
 *
 * - `index`: núcleo de dominio (tipos, Result<T> propio, detección de
 *   solapamiento, recurrencia, disponibilidad, orquestador de turnos).
 *   NO importa "next" en ningún punto del grafo — corre en un worker de
 *   cola, un cron externo o un script, no solo dentro de una Server Action.
 * - `reminders/index`: cálculo de "qué recordatorios están vencidos" y la
 *   interfaz `ReminderDispatcher`. Tampoco importa "next": el disparo real
 *   ocurre en un cron/worker de la app consumidora.
 * - `visibility/index`: resolución de scope de visibilidad (own/team/all).
 *   Importa el tipo `Subject` de `@modulos/security-core` vía `import type`
 *   (costo de runtime cero) y la función real `can()`.
 * - `security/index`: wrapper opcional que envuelve `authedAction()` de
 *   `@modulos/security-core` para exponer turnos como Server Actions
 *   autorizadas. Este SÍ arrastra "next"/"server-only" transitivamente.
 *
 * Igual que `@modulos/notifications` documenta: ningún singleton (si lo
 * hubiera) se referencia desde más de un entry, para no repetir el hallazgo
 * de `@modulos/crud-kit` (mismo Map duplicado entre dos bundles con
 * `splitting: false`).
 */
export default defineConfig({
  entry: {
    index: "src/index.ts",
    "reminders/index": "src/reminders/index.ts",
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
  external: [
    "next",
    "next/headers",
    "next/navigation",
    "@modulos/security-core",
    "zod",
    "rrule",
    "server-only",
  ],
});
