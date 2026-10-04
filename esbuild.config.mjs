import { copyFile, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const packageJson = JSON.parse(
  await readFile(new URL("./package.json", import.meta.url), "utf8"),
);

const userscriptBanner = `// ==UserScript==
// @name         ChatGPT Backup Manager
// @namespace    https://github.com/priyanshusharmapc/ChatGPT-Backup-Manager-Script
// @version      ${packageJson.version}
// @description  Local-first ChatGPT backup/archive manager. Implementation in progress; live acquisition disabled.
// @match        https://chatgpt.com/*
// @grant        none
// ==/UserScript==`;

await build({
  entryPoints: ["src/bootstrap/index.ts"],
  outfile: "dist/chatgpt-backup-manager.user.js",
  bundle: true,
  platform: "browser",
  format: "iife",
  target: ["es2022"],
  charset: "utf8",
  legalComments: "none",
  sourcemap: false,
  minify: false,
  treeShaking: true,
  banner: { js: userscriptBanner },
  define: {
    __CHATGPT_BACKUP_MANAGER_VERSION__: JSON.stringify(packageJson.version),
  },
  logLevel: "info",
});

await build({
  entryPoints: ["src/index/sqlite-worker-entry.ts"],
  outfile: "dist/sqlite-index-worker.js",
  bundle: true,
  platform: "browser",
  format: "esm",
  target: ["es2022"],
  charset: "utf8",
  legalComments: "none",
  sourcemap: false,
  minify: false,
  treeShaking: true,
  logLevel: "info",
});

await build({
  entryPoints: ["src/workers/local-processing-worker-entry.ts"],
  outfile: "dist/local-processing-worker.js",
  bundle: true,
  platform: "browser",
  format: "esm",
  target: ["es2022"],
  charset: "utf8",
  legalComments: "none",
  sourcemap: false,
  minify: false,
  treeShaking: true,
  logLevel: "info",
});

const sqliteWasmUrl = import.meta.resolve(
  "@sqlite.org/sqlite-wasm/sqlite3.wasm",
);
await copyFile(
  fileURLToPath(sqliteWasmUrl),
  new URL("./dist/sqlite3.wasm", import.meta.url),
);
