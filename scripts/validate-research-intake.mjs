import {
  readdir,
  readFile,
} from "node:fs/promises";
import path from "node:path";
import {
  canonicalJson,
  validateStoredResearchRecord,
} from "./research-intake-core.mjs";

async function main() {
  const directory =
    process.argv[2] ?? "research/intake";
  const names = (await readdir(directory))
    .filter(
      (name) =>
        name.endsWith(".json") &&
        name !== "registry.json",
    )
    .sort();

  const records = [];
  const seen = new Set();
  for (const name of names) {
    const stored = JSON.parse(
      await readFile(
        path.join(directory, name),
        "utf8",
      ),
    );
    const normalized =
      validateStoredResearchRecord(stored);
    if (seen.has(normalized.recordId)) {
      throw new Error(
        "duplicate research recordId: " +
          normalized.recordId,
      );
    }
    seen.add(normalized.recordId);
    if (name !== normalized.recordId + ".json") {
      throw new Error(
        "research filename must match recordId: " +
          name,
      );
    }
    records.push({
      recordId: normalized.recordId,
      recordHash: normalized.recordHash,
      capturedAt: normalized.capturedAt,
      sourceName: normalized.source.name,
      license: normalized.source.license,
      disposition: normalized.disposition,
      specImpact: normalized.specImpact.kind,
    });
  }

  const registry = JSON.parse(
    await readFile(
      path.join(directory, "registry.json"),
      "utf8",
    ),
  );
  if (
    registry.schemaVersion !== 1 ||
    !Array.isArray(registry.records)
  ) {
    throw new Error(
      "research intake registry is malformed",
    );
  }
  records.sort((left, right) =>
    left.recordId.localeCompare(right.recordId),
  );
  if (
    canonicalJson(registry.records) !==
    canonicalJson(records)
  ) {
    throw new Error(
      "research intake registry does not match stored records",
    );
  }

  process.stdout.write(
    JSON.stringify({
      directory,
      recordCount: records.length,
      valid: true,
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
