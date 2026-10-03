import { readFile } from "node:fs/promises";
import { build } from "esbuild";

const packageJson = JSON.parse(
  await readFile(new URL("./package.json", import.meta.url), "utf8"),
);

const userscriptBanner = `// ==UserScript==
// @name         ChatGPT Backup Manager
// @namespace    https://github.com/priyanshusharmapc/ChatGPT-Backup-Manager-Script
// @version      ${packageJson.version}
// @description  Local-first ChatGPT backup/archive manager. T001 scaffold only.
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
