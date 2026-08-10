import path from "node:path";

import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "jsdom",
    include: ["tests/e2e/**/*.e2e.test.{ts,tsx}"],
    setupFiles: [
      path.resolve(import.meta.dirname, "../../apps/web/test/setup.ts"),
    ],
    testTimeout: 10_000,
  },
});
