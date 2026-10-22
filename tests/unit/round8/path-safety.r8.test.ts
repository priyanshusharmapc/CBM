import { describe, expect, it } from "vitest";
import { ArchivePathSafetyError, archiveRelativePathSegments, assertSafeArchiveRelativePath } from "../../../src/filesystem/path-safety.js";

function code(p: string, o?: { allowEmpty?: boolean }): string {
  try { archiveRelativePathSegments(p, o); return "OK"; } catch (e) { return (e as ArchivePathSafetyError).code; }
}
describe("R8 path-safety (verified output)", () => {
  it("splits safe relative paths exactly and freezes the result", () => {
    const s = archiveRelativePathSegments("General/Fixture A/Conversation.md");
    expect(s).toEqual(["General", "Fixture A", "Conversation.md"]);
    expect(Object.isFrozen(s)).toBe(true);
    expect(archiveRelativePathSegments("", { allowEmpty: true })).toEqual([]);
  });
  it.each([
    ["", "EMPTY_PATH"], ["/abs", "ABSOLUTE_PATH"], ["C:x", "ABSOLUTE_PATH"], ["z:/y", "ABSOLUTE_PATH"],
    ["a\\b", "BACKSLASH_PATH"], ["a//b", "EMPTY_SEGMENT"], ["a/", "EMPTY_SEGMENT"], ["a/../b", "TRAVERSAL_SEGMENT"],
    ["./a", "TRAVERSAL_SEGMENT"], ["a\0b", "NUL_BYTE"], ["...", "OK"], ["1:a", "OK"], ["a.b/c..d", "OK"],
  ])("%j -> %s", (p, c) => { expect(code(p)).toBe(c); });
  it("assert wrapper throws the typed error and returns undefined on success", () => {
    expect(assertSafeArchiveRelativePath("a/b")).toBeUndefined();
    expect(() => assertSafeArchiveRelativePath("../x")).toThrow(ArchivePathSafetyError);
    try { assertSafeArchiveRelativePath("/x"); } catch (e) { expect((e as Error).name).toBe("ArchivePathSafetyError"); expect((e as Error).message).toBe("archive paths must remain relative to the selected archive root"); }
  });
});
