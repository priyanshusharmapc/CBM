import { readFileSync } from "node:fs";

import { defineConfig } from "vitest/config";

const packageJson = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf8"),
) as { version: string };

export default defineConfig({
  test: {
    environment: "node",
    testTimeout: 30_000,
  },
  define: {
    __CHATGPT_BACKUP_MANAGER_VERSION__: JSON.stringify(packageJson.version),
  },
});
