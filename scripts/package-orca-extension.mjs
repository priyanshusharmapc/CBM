import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";

const template = new URL("../orca-extension/", import.meta.url);
const output = new URL("../dist/orca-extension/", import.meta.url);
const [userscript, archiveClient, manifest] = await Promise.all([
  readFile(new URL("../dist/chatgpt-backup-manager.user.js", import.meta.url), "utf8"),
  readFile(new URL("archive-client.mjs", template), "utf8"),
  readFile(new URL("manifest.json", template), "utf8").then(JSON.parse),
]);
const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
manifest.version = pkg.version;

await mkdir(output, { recursive: true });
// Chromium's extension loader rejects the literal U+FFFF sentinels in the
// bundled string literals. Escape them without changing their runtime value.
const extensionScript = userscript.replaceAll("\uffff", "\\uffff");
await Promise.all([
  writeFile(new URL("manifest.json", output), JSON.stringify(manifest, null, 2) + "\n"),
  copyFile(new URL("archive-worker.mjs", template), new URL("archive-worker.js", output)),
  writeFile(new URL("backup-manager.js", output),
    `(() => {\n"use strict";\n${archiveClient}\n${extensionScript}\n})();\n`),
]);
console.log("Packaged Orca extension in dist/orca-extension");
