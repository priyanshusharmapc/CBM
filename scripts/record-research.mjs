import {
  mkdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import {
  canonicalJson,
  normalizeResearchRecord,
} from "./research-intake-core.mjs";

function args(argv) {
  const result = {};
  for (let index = 0; index < argv.length; index += 1) {
    const key = argv[index];
    if (!key?.startsWith("--")) {
      throw new Error("unexpected argument: " + key);
    }
    const value = argv[index + 1];
    if (value === undefined) {
      throw new Error("missing value for " + key);
    }
    result[key.slice(2)] = value;
    index += 1;
  }
  return result;
}

async function exists(file) {
  try {
    await stat(file);
    return true;
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      error.code === "ENOENT"
    ) {
      return false;
    }
    throw error;
  }
}

async function atomicWrite(file, text) {
  const temporary =
    file + ".tmp-" + process.pid + "-" + Date.now();
  await writeFile(temporary, text, "utf8");
  try {
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}

async function main() {
  const parsed = args(process.argv.slice(2));
  const inputPath = parsed.input;
  const outputDirectory =
    parsed["out-dir"] ?? "research/intake";
  if (!inputPath) {
    throw new Error("--input is required");
  }

  const input = JSON.parse(
    await readFile(inputPath, "utf8"),
  );
  const normalized =
    normalizeResearchRecord(input);
  await mkdir(outputDirectory, {
    recursive: true,
  });

  const recordPath = path.join(
    outputDirectory,
    normalized.recordId + ".json",
  );
  const recordText =
    canonicalJson(normalized) + "\n";

  if (await exists(recordPath)) {
    const existing = await readFile(
      recordPath,
      "utf8",
    );
    if (existing !== recordText) {
      throw new Error(
        "recordId already exists with different content: " +
          normalized.recordId,
      );
    }
  } else {
    await atomicWrite(recordPath, recordText);
  }

  const registryPath = path.join(
    outputDirectory,
    "registry.json",
  );
  let registry = {
    schemaVersion: 1,
    records: [],
  };
  if (await exists(registryPath)) {
    registry = JSON.parse(
      await readFile(registryPath, "utf8"),
    );
  }
  if (
    registry.schemaVersion !== 1 ||
    !Array.isArray(registry.records)
  ) {
    throw new Error(
      "research intake registry is malformed",
    );
  }

  const entry = {
    recordId: normalized.recordId,
    recordHash: normalized.recordHash,
    capturedAt: normalized.capturedAt,
    sourceName: normalized.source.name,
    license: normalized.source.license,
    disposition: normalized.disposition,
    specImpact: normalized.specImpact.kind,
  };
  const existingIndex = registry.records.findIndex(
    (item) =>
      item &&
      typeof item === "object" &&
      item.recordId === normalized.recordId,
  );
  if (existingIndex >= 0) {
    const existing = registry.records[existingIndex];
    if (
      canonicalJson(existing) !==
      canonicalJson(entry)
    ) {
      throw new Error(
        "registry entry conflicts with existing record: " +
          normalized.recordId,
      );
    }
  } else {
    registry.records.push(entry);
  }
  registry.records.sort((left, right) =>
    String(left.recordId).localeCompare(
      String(right.recordId),
    ),
  );
  await atomicWrite(
    registryPath,
    canonicalJson(registry) + "\n",
  );

  process.stdout.write(
    JSON.stringify({
      recordPath,
      registryPath,
      recordHash: normalized.recordHash,
    }) + "\n",
  );
}

main().catch((error) => {
  process.stderr.write(
    (error instanceof Error
      ? error.message
      : String(error)) + "\n",
  );
  process.exitCode = 1;
});
