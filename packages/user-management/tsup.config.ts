import { defineConfig } from "tsup";

/**
 * Un único entry point (`index`): a diferencia de `security-core`
 * (particionado por subpath) o `notifications` (núcleo + `security/`
 * separados), acá todo el paquete depende de `authedAction()` de
 * `security-core` — no hay una porción "sin Next" que valga la pena aislar
 * en su propio bundle. Ver README §"Decisiones y supuestos".
 */
export default defineConfig({
  entry: {
    index: "src/index.ts",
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
    "server-only",
  ],
});
