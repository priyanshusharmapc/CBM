import { micromark } from "micromark";
import { gfm, gfmHtml } from "micromark-extension-gfm";
import { readFileSync, writeFileSync } from "node:fs";
for (const n of ["Conversation", "Conversation - Full Fidelity"]) {
  const md = readFileSync(`/workspace/r9/out/${n}.md`, "utf8");
  const html = micromark(md, { extensions: [gfm()], htmlExtensions: [gfmHtml()] });
  writeFileSync(`/workspace/r9/visual/${n}.html`, `<!doctype html><meta charset=utf-8><style>body{font-family:sans-serif;max-width:900px;margin:auto}table,td,th{border:1px solid #888;border-collapse:collapse}pre{background:#eee}</style>${html}`);
}
