import { defineConfig } from "tsup";

export default defineConfig({
  entry: {
    index: "src/index.ts",
    "api-keys/index": "src/api-keys/index.ts",
    "rate-limit/index": "src/rate-limit/index.ts",
    "webhooks-in/index": "src/webhooks-in/index.ts",
    "webhooks-out/index": "src/webhooks-out/index.ts",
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
    "server-only",
  ],
});
