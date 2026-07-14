import { defineConfig } from "tsup";

export default defineConfig({
  entry: {
    index: "src/index.ts",
    "transitions/index": "src/transitions/index.ts",
    "examples/index": "src/examples/index.ts",
  },
  format: ["esm"],
  dts: true,
  sourcemap: true,
  clean: true,
  splitting: false,
  treeshake: true,
  target: "es2022",
  outDir: "dist",
  external: ["@modulos/security-core", "next", "next/headers", "next/navigation", "zod"],
});
