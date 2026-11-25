import { readFileSync } from "node:fs";

import { configDefaults, defineConfig } from "vitest/config";

const packageJson = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf8"),
) as { version: string };

export default defineConfig({
  test: {
    environment: "node",
    testTimeout: 30_000,
    exclude: [
      ...configDefaults.exclude,
      "**/test-results/**",
      "**/source-snapshot/**",
      "**/working-copy/**",
    ],
    reporters: [...configDefaults.reporters, "json"],
    outputFile: {
      json: "test-results/unit/vitest-results.json",
    },
  },
  define: {
    __CHATGPT_BACKUP_MANAGER_VERSION__: JSON.stringify(packageJson.version),
  },
});
