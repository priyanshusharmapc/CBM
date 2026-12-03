import {
  readFileSync,
  readdirSync,
} from "node:fs";
import { describe, expect, it } from "vitest";

import { normalizeProviderExposedConversation } from "../../src/domain/normalized-content.js";
import { renderCanonicalMarkdown } from "../../src/render/canonical-markdown.js";
import {
  generateOfflineReader,
  type OfflineReaderVendors,
} from "../../src/render/offline-reader.js";
import {
  generateRedactedShareCopy,
  type DerivedFile,
} from "../../src/render/redacted-share-copy.js";
import {
  verifyOptionalDerivedOutputs,
  verifyOptionalDerivedOutputsYielding,
  type CanonicalOptionalSource,
  type OptionalDerivedArtifact,
} from "../../src/verify/optional-derived-output-verifier.js";

function vendors(): OfflineReaderVendors {
  const fontDir = "node_modules/katex/dist/fonts";
  return {
    dompurifyJavaScript: readFileSync(
      "node_modules/dompurify/dist/purify.min.js",
      "utf8",
    ),
    katexJavaScript: readFileSync(
      "node_modules/katex/dist/katex.min.js",
      "utf8",
    ),
    katexStylesheet: readFileSync(
      "node_modules/katex/dist/katex.min.css",
      "utf8",
    ),
    katexWoff2: readdirSync(fontDir)
      .filter((name) => name.endsWith(".woff2"))
      .sort()
      .map((filename) => ({
        filename,
        bytes: new Uint8Array(
          readFileSync(`${fontDir}/${filename}`),
        ),
      })),
  };
}

function source(): CanonicalOptionalSource {
  const conversation = normalizeProviderExposedConversation({
    conversationId: "conv-t041",
    messages: [
      {
        messageId: "m-user",
        sourceRole: "user",
        content: [
          {
            type: "text",
            text: "Explain the provider object.",
          },
        ],
      },
      {
        messageId: "m-assistant",
        sourceRole: "assistant",
        content: [
          {
            type: "text",
            text: "Visible answer.",
          },
          {
            type: "unknown",
            sourceType: "future_widget_v9",
            raw: {
              payload: "opaque-value",
              nested: { retained: true },
            },
          },
        ],
      },
    ],
    nonMessageObjects: [
      {
        objectKind: "unknown",
        sourceType: "future_canvas_v4",
        sourceId: "future-1",
        title: "Future object",
        rawPayload: { objectPayload: "opaque-object" },
      },
    ],
  });
  return {
    conversation,
    standardMarkdown: renderCanonicalMarkdown({
      conversation,
      profile: "standard",
      title: "T041 fixture",
    }),
    fullFidelityMarkdown: renderCanonicalMarkdown({
      conversation,
      profile: "full-fidelity",
      title: "T041 fixture",
    }),
  };
}

function derivedFiles(
  canonical: CanonicalOptionalSource,
): readonly DerivedFile[] {
  const share = generateRedactedShareCopy({
    conversationId: canonical.conversation.conversationId,
    acceptedMarkdown: [
      {
        role: "standard-markdown",
        text: canonical.standardMarkdown,
      },
      {
        role: "full-fidelity-markdown",
        text: canonical.fullFidelityMarkdown,
      },
    ],
  });
  const reader = generateOfflineReader({
    vendors: vendors(),
    conversations: [
      {
        conversationId: canonical.conversation.conversationId,
        projectId: null,
        projectTitle: null,
        title: "T041 fixture",
        standardMarkdown: canonical.standardMarkdown,
        fullFidelityMarkdown: canonical.fullFidelityMarkdown,
        conversation: canonical.conversation,
      },
    ],
  });
  return [...share.files, ...reader.files];
}

function asOptional(
  files: readonly DerivedFile[],
): readonly OptionalDerivedArtifact[] {
  return files.map((file) => ({
    relativePath: file.relativePath,
    bytes: file.bytes,
  }));
}

function replaceJsonFile(
  files: readonly OptionalDerivedArtifact[],
  suffix: string,
  mutate: (value: Record<string, unknown>) => void,
): readonly OptionalDerivedArtifact[] {
  return files.map((file) => {
    if (!file.relativePath.endsWith(suffix)) {
      return file;
    }
    const parsed = JSON.parse(
      new TextDecoder().decode(file.bytes),
    ) as Record<string, unknown>;
    mutate(parsed);
    return {
      relativePath: file.relativePath,
      bytes: new TextEncoder().encode(
        JSON.stringify(parsed) + "\n",
      ),
    };
  });
}

describe("T041 unsupported and optional derived output verifier", () => {
  it("returns the same ordered checks for original and damaged assets after yielding", async () => {
    const canonical = source();
    const original = asOptional(derivedFiles(canonical));
    const damaged = replaceJsonFile(original, "/reader-data.json", (data) => {
      data.searchRecordsSha256 = "0".repeat(64);
    });
    for (const optionalArtifacts of [original, damaged]) {
      const input = { canonicalSources: [canonical], optionalArtifacts };
      let yields = 0;
      const result = await verifyOptionalDerivedOutputsYielding(input, async () => { yields++; });
      expect(result).toEqual(verifyOptionalDerivedOutputs(input));
      expect(result.disposition).toBe(optionalArtifacts === original ? "pass" : "fail");
      expect(yields).toBeGreaterThan(1);
    }
  });

  it("propagates interruption at a verification yield instead of returning partial checks", async () => {
    const canonical = source();
    const input = { canonicalSources: [canonical], optionalArtifacts: derivedFiles(canonical) };
    const interrupted = new Error("verification interrupted");
    let yields = 0;
    await expect(verifyOptionalDerivedOutputsYielding(input, async () => {
      if (++yields === 3) throw interrupted;
    })).rejects.toBe(interrupted);
    expect(yields).toBe(3);
  });

  it("requires every normalized unknown to be explicit or have a declared limitation", () => {
    const canonical = source();
    const explicit = verifyOptionalDerivedOutputs({
      canonicalSources: [canonical],
      optionalArtifacts: [],
    });
    expect(explicit.disposition).toBe("pass");
    expect(explicit.evidenceAuthority).toBe(false);
    expect(explicit.upgradesCanonicalCompleteness).toBe(false);
    expect(explicit.completionAuthority).toBe(false);
    expect(explicit.optionalArtifactsSupplied).toBe(false);
    expect(
      explicit.checks.filter((item) =>
        item.id.startsWith("unsupported:"),
      ).every((item) => item.disposition === "pass"),
    ).toBe(true);

    const hidden: CanonicalOptionalSource = {
      ...canonical,
      fullFidelityMarkdown:
        canonical.fullFidelityMarkdown
          .replaceAll("future_widget_v9", "removed-widget")
          .replaceAll("opaque-value", "removed-value")
          .replaceAll("future_canvas_v4", "removed-object")
          .replaceAll("opaque-object", "removed-object-value"),
    };
    const missing = verifyOptionalDerivedOutputs({
      canonicalSources: [hidden],
      optionalArtifacts: [],
    });
    expect(missing.disposition).toBe("fail");
    expect(
      missing.checks.some(
        (item) =>
          item.id.includes("message:m-assistant:content:1") &&
          item.disposition === "fail",
      ),
    ).toBe(true);
    expect(
      missing.checks.some(
        (item) =>
          item.id.includes("non-message:0") &&
          item.disposition === "fail",
      ),
    ).toBe(true);

    const declared = verifyOptionalDerivedOutputs({
      canonicalSources: [hidden],
      optionalArtifacts: [],
      declaredLimitations: [
        {
          conversationId: "conv-t041",
          location: "message:m-assistant:content:1",
          sourceType: "future_widget_v9",
          reason: "Current renderer cannot display this provider widget.",
        },
        {
          conversationId: "conv-t041",
          location: "non-message:0",
          sourceType: "future_canvas_v4",
          reason: "Current renderer preserves this object only as a declared limitation.",
        },
      ],
    });
    expect(declared.disposition).toBe("pass");
  });

  it("does not accept an unknown source type merely as a substring of another token", () => {
    const canonical = source();
    const mutated: CanonicalOptionalSource = {
      ...canonical,
      fullFidelityMarkdown:
        canonical.fullFidelityMarkdown.replace(
          "future_widget_v9",
          "prefixfuture_widget_v9",
        ),
    };
    const result = verifyOptionalDerivedOutputs({
      canonicalSources: [mutated],
      optionalArtifacts: [],
    });
    expect(
      result.checks.find(
        (item) => item.id === "unsupported:conv-t041:message:m-assistant:content:1",
      )?.disposition,
    ).toBe("fail");
  });

  it("verifies share-copy and reader identity while keeping them non-authoritative", () => {
    const canonical = source();
    const result = verifyOptionalDerivedOutputs({
      canonicalSources: [canonical],
      optionalArtifacts: asOptional(derivedFiles(canonical)),
    });
    expect(result.disposition).toBe("pass");
    expect(result.cleanOptionalVerificationAllowed).toBe(true);
    expect(result.evidenceAuthority).toBe(false);
    expect(result.upgradesCanonicalCompleteness).toBe(false);
    expect(result.completionAuthority).toBe(false);
    expect(result.optionalArtifactsSupplied).toBe(true);
    expect(
      result.checks.find((item) =>
        item.id.startsWith("share-copy:source-binding:"),
      )?.disposition,
    ).toBe("pass");
    expect(
      result.checks.find((item) => item.id === "reader:identity")
        ?.disposition,
    ).toBe("pass");
    expect(
      result.checks.find(
        (item) => item.id === "optional-output-authority-boundary",
      )?.disposition,
    ).toBe("pass");
  });

  it("fails optional identity/authority tampering without changing canonical completeness authority", () => {
    const canonical = source();
    const files = asOptional(derivedFiles(canonical));
    const wrongShare = replaceJsonFile(
      files,
      "redacted-share-copy-manifest.json",
      (manifest) => {
        manifest.conversationId = "wrong-conversation";
      },
    );
    const shareResult = verifyOptionalDerivedOutputs({
      canonicalSources: [canonical],
      optionalArtifacts: wrongShare,
    });
    expect(shareResult.disposition).toBe("fail");
    expect(shareResult.evidenceAuthority).toBe(false);
    expect(shareResult.upgradesCanonicalCompleteness).toBe(false);

    const wrongReader = replaceJsonFile(
      files,
      "reader-data.json",
      (data) => {
        const conversations = data.conversations as
          | Record<string, unknown>[]
          | undefined;
        if (conversations?.[0] !== undefined) {
          conversations[0].canonicalConversationId =
            "wrong-conversation";
        }
      },
    );
    const readerResult = verifyOptionalDerivedOutputs({
      canonicalSources: [canonical],
      optionalArtifacts: wrongReader,
    });
    expect(readerResult.disposition).toBe("fail");
    expect(
      readerResult.checks.find(
        (item) => item.id === "reader:identity",
      )?.disposition,
    ).toBe("fail");
    expect(readerResult.evidenceAuthority).toBe(false);
    expect(readerResult.upgradesCanonicalCompleteness).toBe(false);

    const wrongAuthority = replaceJsonFile(
      files,
      "reader-manifest.json",
      (manifest) => {
        manifest.archiveAuthority = true;
      },
    );
    const authorityResult = verifyOptionalDerivedOutputs({
      canonicalSources: [canonical],
      optionalArtifacts: wrongAuthority,
    });
    expect(authorityResult.disposition).toBe("fail");
    expect(
      authorityResult.checks.find(
        (item) => item.id === "reader:authority",
      )?.disposition,
    ).toBe("fail");
    expect(authorityResult.completionAuthority).toBe(false);
  });
});
