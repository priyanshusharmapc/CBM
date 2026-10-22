import { describe, expect, it } from "vitest";
import { FileSystemAccessArchiveAdapter } from "../../../src/filesystem/file-system-access.js";
import { subscribeOperationalActivity, type OperationalActivityEvent } from "../../../src/logging/operational-activity.js";
import { MemoryFileSystemAccess } from "../../helpers/memory-file-system-access.js";

function rootWithEntries(names: string[]) {
  return {
    kind: "directory",
    name: "",
    async *entries() { for (const n of names) yield [n, { kind: "file", name: n }]; },
  };
}

describe("R8 mutation gaps 4 (filesystem)", () => {
  it("directory listing rejects entry names containing a slash, a backslash, or only whitespace", async () => {
    for (const bad of ["a/b", "a\\b", "  "]) {
      const fs = new FileSystemAccessArchiveAdapter(rootWithEntries(["ok.txt", bad]) as never);
      await expect(fs.listDirectory("")).rejects.toThrow("directory enumeration returned an unsafe entry name");
    }
    const fs = new FileSystemAccessArchiveAdapter(rootWithEntries(["b.txt", "a.txt"]) as never);
    expect(await fs.listDirectory("")).toEqual([{ name: "a.txt", kind: "file" }, { name: "b.txt", kind: "file" }]);
  });
  it("removing a file that is not there returns false and traces removed:false", async () => {
    const memory = new MemoryFileSystemAccess();
    memory.setFile("Dir/keep.txt", new Uint8Array([1]));
    const fs = new FileSystemAccessArchiveAdapter(memory.root);
    const seen: OperationalActivityEvent[] = [];
    const off = subscribeOperationalActivity((e) => { seen.push(e); });
    try {
      expect(await fs.removeFile("Dir/missing.txt")).toBe(false);
      expect(await fs.removeFile("Dir/keep.txt")).toBe(true);
    } finally { off(); }
    const done = seen.filter((e) => e.eventType === "filesystem.remove-complete").map((e) => e.data.removed);
    expect(done).toEqual([false, true]);
  });
});

import { planConversationAttachmentPath } from "../../../src/archive/path-planner.js";
import { PORTABLE_PRODUCTION_PATH_BUDGET, qualifySelectedRootPathBudget } from "../../../src/application/production-archive-runtime.js";

describe("R8 mutation gaps 4b (path budget)", () => {
  it("an attachment under an empty conversation root has no leading slash or empty segment", () => {
    const b = { archiveRootAbsoluteLength: 30, maxAbsolutePathLength: 220, maxSegmentLength: 96, collisionSuffixReserve: 20 };
    expect(planConversationAttachmentPath({ conversationRoot: "", originalFilename: "a.pdf", budget: b }).relativePath).toBe("Attachments/attachment_a.pdf");
    expect(planConversationAttachmentPath({ conversationRoot: "General/Chat/", originalFilename: "a.pdf", budget: b }).relativePath).toBe("General/Chat/Attachments/attachment_a.pdf");
  });
  it("the root-qualification probe fills the budget exactly: no separator when the root length is 0, one when it is set", async () => {
    const memory = new MemoryFileSystemAccess();
    const fs = new FileSystemAccessArchiveAdapter(memory.root);
    const portable = await qualifySelectedRootPathBudget(memory.root as never, fs, PORTABLE_PRODUCTION_PATH_BUDGET, "t1");
    expect([portable.qualified, portable.cleanupSucceeded, portable.probeRelativePathLength]).toEqual([true, true, 220]);
    const rooted = await qualifySelectedRootPathBudget(memory.root as never, fs, { ...PORTABLE_PRODUCTION_PATH_BUDGET, archiveRootAbsoluteLength: 30 }, "t2");
    expect([rooted.qualified, rooted.probeRelativePathLength]).toEqual([true, 189]);
    expect(await fs.listDirectory("")).toEqual([]);
  });
});
