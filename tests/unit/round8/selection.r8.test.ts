import { describe, expect, it } from "vitest";
import { resolveProductionSelection, PRODUCTION_SELECTION_VERSION } from "../../../src/application/production-selection.js";
import { filterPreparedImportSourceAttachments } from "../../../src/application/prepared-source-selection.js";

// Fixture shapes: chat attachments (file + image) and Project library Sources.
const inventory = {
  conversationAttachments: [
    { identity: { assetId: "file-fake-pdf" }, conversationIds: ["conv-a"] },
    { identity: { assetId: "file-fake-png" }, conversationIds: ["conv-b"] },
    { identity: { assetId: "file-fake-shared" }, conversationIds: ["conv-b", "conv-c"] },
  ],
  projectSources: [
    { identity: { id: "src-fake-notes" }, projectIds: ["g-p-one"] },
    { identity: { id: "src-fake-sheet" }, projectIds: ["g-p-two"] },
  ],
} as never;
const rt = (inherit: boolean, selectedOnly: boolean) => ({ processing: { attachmentsInheritParent: inherit, projectSourcesSelectedOnly: selectedOnly } }) as never;
const run = (r: unknown, o: Record<string, string[]> = {}) => resolveProductionSelection({ inventory, runtime: r as never, selectedConversationIds: [" conv-c ", "conv-a", "conv-a", ""], selectedProjectIds: ["g-p-one"], explicitlySelectedAttachmentIds: [], explicitlySelectedProjectSourceIds: [], ...o });

describe("R8 production-selection (verified output)", () => {
  it("inherits attachments from selected parents and sources from selected projects", () => {
    expect(run(rt(true, false))).toEqual({ version: PRODUCTION_SELECTION_VERSION, conversationIds: ["conv-a", "conv-c"], attachmentIds: ["file-fake-pdf", "file-fake-shared"], projectSourceIds: ["src-fake-notes"] });
  });
  it("only explicit picks when inheritance is off / selected-only is on", () => {
    expect(run(rt(false, true), { explicitlySelectedAttachmentIds: ["file-fake-png"], explicitlySelectedProjectSourceIds: ["src-fake-sheet"] })).toEqual({ version: "production-selection-1", conversationIds: ["conv-a", "conv-c"], attachmentIds: ["file-fake-png"], projectSourceIds: ["src-fake-sheet"] });
    expect(run(rt(false, true)).attachmentIds).toEqual([]);
    expect(run(rt(false, true)).projectSourceIds).toEqual([]);
  });
});

describe("R8 prepared-source-selection (verified output)", () => {
  const source = {
    result: {
      candidates: [
        { id: "c1", assetReferences: [ { providerId: "file-img", sourceEntryPath: "img.png" }, { providerId: "file-doc", sourceEntryPath: "doc.pdf" }, { providerId: null, sourceEntryPath: "x" } ] },
        { id: "c2", assetReferences: [ { providerId: "file-doc", sourceEntryPath: null } ] },
      ],
      assetCatalog: [ { path: "img.png" }, { path: "doc.pdf" }, { path: "orphan.bin" } ],
      other: 7,
    },
    assessment: { a: 1 }, projection: { assetCount: 3, conversationCount: 2 }, discovery: { d: 1 },
    readEntryBytes: (p: string, m: number) => Promise.resolve(p + ":" + String(m)), retain: () => "retained", close: () => "closed",
  };
  it("keeps only provider:-prefixed selected assets and their catalog entries", async () => {
    const out = filterPreparedImportSourceAttachments(source as never, ["provider:file-doc", "file-img", "provider:"]) as never as typeof source;
    expect(out.result.candidates).toEqual([
      { id: "c1", assetReferences: [ { providerId: "file-doc", sourceEntryPath: "doc.pdf" } ] },
      { id: "c2", assetReferences: [ { providerId: "file-doc", sourceEntryPath: null } ] },
    ]);
    expect(out.result.assetCatalog).toEqual([ { path: "doc.pdf" } ]);
    expect(out.projection).toEqual({ assetCount: 1, conversationCount: 2 });
    expect((out.result as { other: number }).other).toBe(7);
    expect(await out.readEntryBytes("doc.pdf", 9)).toBe("doc.pdf:9");
    expect([out.retain(), out.close()]).toEqual(["retained", "closed"]);
    const none = filterPreparedImportSourceAttachments(source as never, []) as never as typeof source;
    expect(none.result.assetCatalog).toEqual([]);
    expect(none.projection.assetCount).toBe(0);
  });
});
