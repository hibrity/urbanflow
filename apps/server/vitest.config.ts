import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    globals: true,
    testTimeout: 30000,
    env: { URBANFLOW_DB_TYPE: "sqlite" },
  },
  resolve: {
    alias: { "@urbanflow/shared": path.resolve(__dirname, "../../packages/shared/src/index.ts") },
  },
});
