import { describe, expect, it } from "vitest";

import {
  ArchivePathSafetyError,
  archiveRelativePathSegments,
  assertSafeArchiveRelativePath,
} from "../../src/filesystem/path-safety.js";

describe("T056 archive path safety", () => {
  it("accepts canonical archive-relative paths without mutating them", () => {
    expect(
      archiveRelativePathSegments(
        "Projects/P/Conversations/C/Raw Conversation.json",
      ),
    ).toEqual([
      "Projects",
      "P",
      "Conversations",
      "C",
      "Raw Conversation.json",
    ]);

    expect(() =>
      assertSafeArchiveRelativePath(
        ".chatgpt-backup-manager-capability-probe.bin",
      ),
    ).not.toThrow();
  });

  it.each([
    "/absolute",
    "C:/absolute",
    "../escape",
    "General/../escape",
    "General/./file",
    "General//file",
    "General\\file",
    "General/file\0tail",
  ])("rejects out-of-root or ambiguous path %s", (path) => {
    expect(() =>
      assertSafeArchiveRelativePath(path),
    ).toThrowError(ArchivePathSafetyError);
  });

  it("permits empty path only when explicitly representing the selected root", () => {
    expect(() =>
      archiveRelativePathSegments(""),
    ).toThrowError(ArchivePathSafetyError);

    expect(
      archiveRelativePathSegments("", { allowEmpty: true }),
    ).toEqual([]);
  });
});
