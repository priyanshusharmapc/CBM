import { access, readFile } from "node:fs/promises";

const requiredPaths = [
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "esbuild.config.mjs",
  "src/bootstrap/index.ts",
  "src/shared/constants.ts",
  "tests/unit/scaffold.test.ts",
  "dist/chatgpt-backup-manager.user.js",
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

if (typeof packageJson.packageManager !== "string" || !/^npm@\d/.test(packageJson.packageManager)) {
  throw new Error("packageManager must pin the npm version used to create the lockfile");
}

const sourceConstants = await readFile(
  new URL("../src/shared/constants.ts", import.meta.url),
  "utf8",
);
if (!sourceConstants.includes("LIVE_ACQUISITION_ENABLED = false")) {
  throw new Error("Live acquisition safety constant is not explicitly disabled");
}

const bundle = await readFile(
  new URL("../dist/chatgpt-backup-manager.user.js", import.meta.url),
  "utf8",
);

if (!bundle.startsWith("// ==UserScript==")) {
  throw new Error("Userscript metadata banner is missing");
}

const forbiddenNetworkPrimitives = [
  /\bfetch\s*\(/,
  /\bXMLHttpRequest\b/,
  /\bGM_xmlhttpRequest\b/,
  /\bWebSocket\b/,
];

for (const pattern of forbiddenNetworkPrimitives) {
  if (pattern.test(bundle)) {
    throw new Error(`T001 bundle contains forbidden network primitive: ${pattern}`);
  }
}

console.log("T001 scaffold verification passed.");
