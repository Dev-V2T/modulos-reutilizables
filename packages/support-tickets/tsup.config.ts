import { defineConfig } from "tsup";

export default defineConfig({
  entry: {
    index: "src/index.ts",
    "actions/index": "src/actions/index.ts",
    "crud/index": "src/crud/index.ts",
    "notifications/index": "src/notifications/index.ts",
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
    "@modulos/security-core",
    "@modulos/business-rules",
    "@modulos/crud-kit",
    "@modulos/notifications",
    "@supabase/supabase-js",
    "next",
    "next/headers",
    "next/navigation",
    "zod",
  ],
});
