// CLI: write the corpus outputs to a folder (default /workspace/r9/out) for
// visual inspection, and (with --update) refresh the golden files.
import { mkdirSync, writeFileSync } from "node:fs";
import { renderCorpus, GOLDEN_DIR } from "./corpus.js";
import { goldenFiles } from "./golden-files.js";
const out = process.argv[2] ?? "/workspace/r9/out";
mkdirSync(out, { recursive: true });
const { baseline } = await renderCorpus();
for (const artifact of baseline.artifacts) {
  writeFileSync(`${out}/${artifact.relativePath}`, artifact.bytes);
  console.log(artifact.kind, artifact.relativePath, artifact.sha256);
}
if (process.argv.includes("--update")) {
  mkdirSync(GOLDEN_DIR, { recursive: true });
  for (const [name, text] of await goldenFiles(baseline)) {
    writeFileSync(`${GOLDEN_DIR}${name}`, text);
    console.log("golden", name);
  }
}
