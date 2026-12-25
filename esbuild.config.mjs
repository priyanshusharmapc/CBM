import {
  copyFile,
  readFile,
  readdir,
  writeFile,
} from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { build } from "esbuild";

const packageJson = JSON.parse(
  await readFile(
    new URL("./package.json", import.meta.url),
    "utf8",
  ),
);

// BUG-R9-14: a deterministic build id (package version + a fingerprint of
// every src/ file) is stamped into transcripts, run reports and the archive.
async function sourceFingerprint() {
  const root = fileURLToPath(new URL("./src/", import.meta.url));
  const entries = (await readdir(root, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => `${entry.parentPath ?? entry.path}/${entry.name}`.slice(root.length).replaceAll("\\", "/"))
    .sort();
  const hash = createHash("sha256");
  for (const relative of entries) {
    hash.update(relative);
    hash.update("\0");
    hash.update(await readFile(`${root}${relative}`));
    hash.update("\0");
  }
  return hash.digest("hex").slice(0, 12);
}
const productBuildId = `${packageJson.version}+src.${await sourceFingerprint()}`;

const sqliteWasmUrl = import.meta.resolve(
  "@sqlite.org/sqlite-wasm/sqlite3.wasm",
);
const sqliteWasmPath =
  fileURLToPath(sqliteWasmUrl);
const sqliteWasmBytes =
  await readFile(sqliteWasmPath);
const sqliteWasmBase64 =
  Buffer.from(sqliteWasmBytes).toString(
    "base64",
  );

await build({
  entryPoints: [
    "src/index/sqlite-worker-entry.ts",
  ],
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
  define: {
    __CBM_SQLITE_WASM_BASE64__:
      JSON.stringify(sqliteWasmBase64),
  },
  logLevel: "info",
});

const sqliteWorkerSourceRaw =
  await readFile(
    new URL(
      "./dist/sqlite-index-worker.js",
      import.meta.url,
    ),
    "utf8",
  );
const sqliteWorkerSource =
  sqliteWorkerSourceRaw.replaceAll(
    "import.meta.url",
    JSON.stringify(
      "https://chatgpt.com/__chatgpt_backup_manager__/sqlite-index-worker.js",
    ),
  );
if (
  sqliteWorkerSource.includes(
    "import.meta.url",
  )
) {
  throw new Error(
    "SQLite worker bundle retained an unpatched import.meta.url",
  );
}
await build({
  entryPoints: [
    "src/workers/local-processing-worker-entry.ts",
  ],
  outfile:
    "dist/local-processing-worker.js",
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

const localProcessingWorkerSource =
  await readFile(
    new URL(
      "./dist/local-processing-worker.js",
      import.meta.url,
    ),
    "utf8",
  );
const dompurifyJavaScript =
  await readFile(
    new URL(
      "./node_modules/dompurify/dist/purify.min.js",
      import.meta.url,
    ),
    "utf8",
  );
const katexJavaScript =
  await readFile(
    new URL(
      "./node_modules/katex/dist/katex.min.js",
      import.meta.url,
    ),
    "utf8",
  );
const katexStylesheet =
  await readFile(
    new URL(
      "./node_modules/katex/dist/katex.min.css",
      import.meta.url,
    ),
    "utf8",
  );
const katexFontDirectory =
  new URL(
    "./node_modules/katex/dist/fonts/",
    import.meta.url,
  );
const katexFontNames =
  (
    await readdir(
      katexFontDirectory,
    )
  )
    .filter((name) =>
      name.endsWith(".woff2"),
    )
    .sort();
const katexFontsBase64 =
  JSON.stringify(
    await Promise.all(
      katexFontNames.map(
        async (filename) => ({
          filename,
          base64:
            Buffer.from(
              await readFile(
                new URL(
                  filename,
                  katexFontDirectory,
                ),
              ),
            ).toString("base64"),
        }),
      ),
    ),
  );

const userscriptBanner = `// ==UserScript==
// @name         ChatGPT Backup Manager
// @namespace    https://github.com/priyanshusharmapc/ChatGPT-Backup-Manager-Script
// @version      ${packageJson.version}
// @description  Back up your ChatGPT chats and projects to a local folder as Raw JSON, Markdown, DOCX, and a SQLite index.
// @match        https://chatgpt.com/*
// @grant        GM_xmlhttpRequest
// @connect      127.0.0.1
// ==/UserScript==`;

const { outputFiles: [userscript] } = await build({
  entryPoints: ["src/bootstrap/index.ts"],
  inject: [fileURLToPath(new URL("./src/shared/browser-immediate.ts", import.meta.url))],
  outfile:
    "dist/chatgpt-backup-manager.user.js",
  write: false,
  bundle: true,
  platform: "browser",
  format: "iife",
  target: ["es2022"],
  charset: "utf8",
  legalComments: "none",
  sourcemap: false,
  // Keep the production bootstrap compact without obscuring the embedded
  // worker source strings. Worker bundles themselves are always built with
  // minify: false so verify:readable-workers can audit them directly.
  minifyWhitespace: true,
  treeShaking: true,
  banner: { js: userscriptBanner },
  define: {
    __CHATGPT_BACKUP_MANAGER_VERSION__:
      JSON.stringify(packageJson.version),
    __CBM_BUILD_ID__:
      JSON.stringify(productBuildId),
    __CBM_SQLITE_INDEX_WORKER_SOURCE__:
      JSON.stringify(sqliteWorkerSource),
    __CBM_LOCAL_PROCESSING_WORKER_SOURCE__:
      JSON.stringify(localProcessingWorkerSource),
    __CBM_DOMPURIFY_JS__:
      JSON.stringify(
        dompurifyJavaScript,
      ),
    __CBM_KATEX_JS__:
      JSON.stringify(
        katexJavaScript,
      ),
    __CBM_KATEX_CSS__:
      JSON.stringify(
        katexStylesheet,
      ),
    __CBM_KATEX_FONTS_BASE64__:
      JSON.stringify(
        katexFontsBase64,
      ),
  },
  logLevel: "info",
});

// Chrome's extension loader rejects literal U+FFFF in the bundled string
// literals. Escape the sentinel before installation and preserve its value.
await writeFile(userscript.path, userscript.text.replaceAll("\uffff", "\\uffff"));

await copyFile(
  sqliteWasmPath,
  new URL(
    "./dist/sqlite3.wasm",
    import.meta.url,
  ),
);

console.log(`Built ${productBuildId}`);
