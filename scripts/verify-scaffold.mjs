import { access, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { readPins } from "./toolchain-preflight.mjs";

const requiredPaths = [
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "esbuild.config.mjs",
  "src/bootstrap/index.ts",
  "src/shared/constants.ts",
  "src/compliance/live-acquisition.ts",
  "tests/unit/scaffold.test.ts",
  "dist/chatgpt-backup-manager.user.js",
  "dist/sqlite-index-worker.js",
  "dist/local-processing-worker.js",
  "dist/sqlite3.wasm",
];

for (const path of requiredPaths) {
  await access(new URL(`../${path}`, import.meta.url));
}

const packageJson = JSON.parse(
  await readFile(new URL("../package.json", import.meta.url), "utf8"),
);

for (const [sectionName, section] of Object.entries({
  dependencies: packageJson.dependencies ?? {},
  devDependencies: packageJson.devDependencies ?? {},
})) {
  for (const [name, version] of Object.entries(section)) {
    if (typeof version !== "string" || !/^\d/.test(version)) {
      throw new Error(
        `${sectionName} dependency ${name} is not save-exact pinned: ${String(version)}`,
      );
    }
  }
}

if (typeof packageJson.packageManager !== "string" || !/^npm@\d+\.\d+\.\d+$/.test(packageJson.packageManager)) {
  throw new Error("packageManager must pin the exact npm version used to create the lockfile");
}

// The shared preflight owns the static pin cross-checks: .nvmrc, .node-version,
// packageManager, engines, lock root metadata and the G-OUT manifest.
const pinCheck = readPins(fileURLToPath(new URL("../", import.meta.url)));
if (pinCheck.failures.length > 0) {
  throw new Error(
    `Toolchain pins are inconsistent: ${pinCheck.failures.map((item) => item.code + " " + item.message).join("; ")}`,
  );
}

const sourceConstants = await readFile(
  new URL("../src/shared/constants.ts", import.meta.url),
  "utf8",
);
if (
  !sourceConstants.includes(
    'IMPLEMENTATION_STAGE = "live-backup-restoration-in-progress"',
  ) ||
  !sourceConstants.includes("LIVE_ACQUISITION_ENABLED =")
) {
  throw new Error(
    "Scaffold must expose the live-backup restoration stage and implementation flag",
  );
}

const complianceSource = await readFile(
  new URL("../src/compliance/live-acquisition.ts", import.meta.url),
  "utf8",
);
for (const requiredLiteral of [
  'LIVE_ACQUISITION_RELEASE_STATUS =\n  "LIVE_BACKUP_RESTORATION_IN_PROGRESS"',
  "personalChatGPTAccountQualificationAllowed: true",
  "ownerAuthorizationRequiredForPersonalQualification: true",
  "userRunRequired: true",
  "protectiveMeasureBypassAllowed: false",
]) {
  if (!complianceSource.includes(requiredLiteral)) {
    throw new Error(
      `T026 compliance source is missing required fail-closed literal: ${requiredLiteral}`,
    );
  }
}

const bundle = await readFile(
  new URL("../dist/chatgpt-backup-manager.user.js", import.meta.url),
  "utf8",
);

if (!bundle.startsWith("// ==UserScript==")) {
  throw new Error("Userscript metadata banner is missing");
}

// The production userscript may contain the signed-in live client. Default CI
// uses fixtures/mocks. The local-processing Worker remains network-free.
const forbiddenWorkerNetworkPrimitives = [
  /\bfetch\s*\(/,
  /\bXMLHttpRequest\b/,
  /\bGM_xmlhttpRequest\b/,
  /\bWebSocket\b/,
];

console.log("T001 scaffold verification passed.");


const sqliteWasm = await readFile(
  new URL("../dist/sqlite3.wasm", import.meta.url),
);
if (
  sqliteWasm.byteLength < 4 ||
  sqliteWasm[0] !== 0x00 ||
  sqliteWasm[1] !== 0x61 ||
  sqliteWasm[2] !== 0x73 ||
  sqliteWasm[3] !== 0x6d
) {
  throw new Error("dist/sqlite3.wasm is not a valid WebAssembly binary");
}

const sqliteWorker = await readFile(
  new URL("../dist/sqlite-index-worker.js", import.meta.url),
  "utf8",
);
if (!sqliteWorker.includes("archive-index")) {
  throw new Error("SQLite worker bundle does not contain the Archive Index protocol");
}

const localProcessingWorker = await readFile(
  new URL("../dist/local-processing-worker.js", import.meta.url),
  "utf8",
);
if (!localProcessingWorker.includes("normalize-conversation")) {
  throw new Error(
    "Local processing worker bundle does not contain the T057 protocol",
  );
}
for (const pattern of forbiddenWorkerNetworkPrimitives) {
  if (pattern.test(localProcessingWorker)) {
    throw new Error(
      `T057 local processing worker contains forbidden network primitive: ${pattern}`,
    );
  }
}
