import {
  readFile,
} from "node:fs/promises";

import {
  describe,
  expect,
  it,
} from "vitest";

import {
  validateRepresentativeCorpus,
} from "../../scripts/validate-representative-corpus.mjs";

describe("T051 representative corpus fixture intake", () => {
  it("accepts only isolated sanitized fixtures with recorded Drive provenance", async () => {
    const result =
      await validateRepresentativeCorpus();

    expect(result.task).toBe("T051");
    expect(
      result.sourceCorpusRootFolderId,
    ).toBe(
      "1KXuaYG3pJsRPPPuePW5b7xWdNzARMOJ8",
    );
    expect(
      result.sourceMutationPerformed,
    ).toBe(false);
    expect(result.fixtureCount).toBe(5);
    expect(
      result.fixtures.map(
        (fixture) => fixture.fixtureId,
      ),
    ).toEqual([
      "chatgpt-mantis-short",
      "third-party-iit-structured",
      "raw-openai-tool-rich",
      "raw-openai-multimodal",
      "raw-openai-branching-table",
    ]);
    for (const fixture of result.fixtures) {
      expect(fixture.fixtureSha256).toMatch(
        /^[a-f0-9]{64}$/,
      );
      expect(fixture.byteLength).toBeGreaterThan(
        100,
      );
      expect(
        fixture.messageCount,
      ).toBeGreaterThan(0);
    }
  });

  it("keeps source-provider metadata outside copied conversation text", async () => {
    const fixture = JSON.parse(
      await readFile(
        "tests/fixtures/representative-corpus/third-party-iit-structured.json",
        "utf8",
      ),
    );

    const text = JSON.stringify(
      fixture.messages,
    );
    expect(text).not.toMatch(
      /[A-Za-z]:\\\\Users\\\\/i,
    );
    expect(text).not.toMatch(
      /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i,
    );
    expect(text).not.toMatch(
      /session[_ -]?id|thread[_ -]?id/i,
    );
    expect(text).not.toContain(
      "drive.google.com",
    );
  });

  it("preserves official-export-shaped topology for the real normalization path", async () => {
    for (const file of [
      "raw-openai-tool-rich.json",
      "raw-openai-multimodal.json",
      "raw-openai-branching-table.json",
    ]) {
      const fixture = JSON.parse(
        await readFile(
          "tests/fixtures/representative-corpus/" +
            file,
          "utf8",
        ),
      );
      expect(
        fixture.fixtureKind,
      ).toBe("official-export-record");
      expect(
        Object.keys(
          fixture.rawConversation.mapping,
        ),
      ).toHaveLength(
        fixture.expected.mappingNodeCount,
      );
      expect(
        fixture.rawConversation.mapping[
          fixture.rawConversation.current_node
        ],
      ).toBeDefined();
    }
  });

  it("preserves representative structural characteristics needed by later conversion/visual qualification", async () => {
    const short = JSON.parse(
      await readFile(
        "tests/fixtures/representative-corpus/chatgpt-mantis-short.json",
        "utf8",
      ),
    );
    const long = JSON.parse(
      await readFile(
        "tests/fixtures/representative-corpus/third-party-iit-structured.json",
        "utf8",
      ),
    );

    expect(
      short.messages.map(
        (message: { role: string }) =>
          message.role,
      ),
    ).toEqual([
      "user",
      "assistant",
      "user",
      "assistant",
      "assistant",
    ]);
    expect(
      long.messages[1].text,
    ).toContain("## 5. Why the mathematics matters");
    expect(
      long.messages[1].text,
    ).toContain("Φ");
  });
});
