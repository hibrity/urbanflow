import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: { testTimeout: 30000 },
  resolve: {
    alias: { "@urbanflow/shared": path.resolve(__dirname, "../../packages/shared/src/index.ts") },
  },
});
