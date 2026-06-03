import path from "node:path";
import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

const directory = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(directory, "src"),
      "server-only": path.resolve(directory, "tests/support/server-only.ts"),
    },
  },
  test: {
    environment: "node",
    exclude: ["tests/e2e/**"],
    include: ["tests/**/*.spec.ts"],
  },
});
