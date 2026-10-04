import {
  normalizeProviderExposedConversation,
  type ProviderExposedMessageInput,
} from "../../../src/domain/normalized-content.js";

const SHA = "ab".repeat(32);

function longPrompt(index: number): string {
  const paragraph =
    "This deliberately long prompt exercises wrapping, paragraph continuity, exact preservation, and the Prompt Index without relying on visual truncation. ";
  return [
    "Prompt " + String(index) + " timestamp 2026-10-04T18:" +
      String(index).padStart(2, "0") + ":00.000Z",
    "",
    paragraph.repeat(8),
    "",
    "| Metric | Value | Note |",
    "| --- | ---: | :--- |",
    "| row-" + String(index) + " | " + String(index * 7) +
      " | table cell with escaped pipe a\\|b |",
    "",
    "1. first ordered item",
    "2. second ordered item",
    "- unordered alpha",
    "- unordered beta",
    "",
    "Inline math $x^2+y^2=z^2$ and display math $$E=mc^2$$.",
  ].join("\n");
}

function generatedPromptMessages(): ProviderExposedMessageInput[] {
  const messages: ProviderExposedMessageInput[] = [];
  for (let index = 1; index <= 24; index += 1) {
    messages.push({
      messageId: "t050-user-" + String(index),
      sourceRole: "user",
      sourceExtras: {
        createdAt:
          "2026-10-04T18:" +
          String(index).padStart(2, "0") +
          ":00.000Z",
      },
      content: [
        {
          type: "text",
          text: longPrompt(index),
        },
      ],
    });
    if (index % 3 === 0) {
      messages.push({
        messageId:
          "t050-assistant-" + String(index) + "-a",
        sourceRole: "assistant",
        content: [
          {
            type: "text",
            text:
              "Assistant response " + String(index) +
              " starts with a long explanatory paragraph. " +
              "Readable output must preserve every message and remain navigable. ".repeat(7),
          },
        ],
      });
      messages.push({
        messageId:
          "t050-assistant-" + String(index) + "-b",
        sourceRole: "assistant",
        content: [
          {
            type: "text",
            text:
              "Consecutive assistant continuation: this same-role message must remain a distinct transcript event.",
          },
        ],
      });
    } else {
      messages.push({
        messageId:
          "t050-assistant-" + String(index),
        sourceRole: "assistant",
        content: [
          {
            type: "text",
            text:
              "Assistant response " + String(index) +
              ". This content is intentionally ordinary so the prompt-index stress comes from many real user turns.",
          },
        ],
      });
    }
  }
  return messages;
}

export function createT050AdversarialConversation() {
  const messages = generatedPromptMessages();
  messages.push({
    messageId: "t050-user-adversarial",
    sourceRole: "user",
    sourceExtras: {
      createdAt: "2026-10-04T18:59:00.000Z",
    },
    content: [
      {
        type: "text",
        text: [
          "Adversarial final prompt with all major structural forms.",
          "",
          "# literal heading from source",
          "",
          "| A | B | C |",
          "| :--- | ---: | :---: |",
          "| alpha | 123456789 | centered |",
          "| a\\|b | long value that must remain readable | $\\alpha+\\beta$ |",
          "",
          "1. ordered one",
          "2. ordered two",
          "   - nested-ish source text",
          "",
          "Inline math $\\int_0^1 x^2 dx$ and display:",
          "$$\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}$$",
          "",
          "Citation labels, assets, Deep Research, tools, and unknown blocks follow in the assistant response.",
        ].join("\n"),
      },
    ],
  });
  messages.push({
    messageId: "t050-assistant-adversarial",
    sourceRole: "assistant",
    sourceExtras: {
      createdAt: "2026-10-04T19:00:00.000Z",
    },
    content: [
      {
        type: "text",
        text:
          "Adversarial response opening. Supplementary Unicode survives: 😀 🚀 𐀀. " +
          "The following long unbroken token tests wrapping: " +
          "X".repeat(260),
      },
      {
        type: "code",
        language: "typescript",
        code: [
          "const huge = " + JSON.stringify("Y".repeat(320)) + ";",
          "~~~",
          "nested fence marker above must not terminate the generated fence",
          "~~~~~~",
          "console.log(huge.length);",
        ].join("\n"),
      },
      {
        type: "execution-output",
        stream: "stdout",
        exitCode: 0,
        output:
          "execution output line 1\n" +
          "result=".repeat(40),
      },
      {
        type: "citation-reference",
        reference: {
          title: "Visual QA source with parentheses (part A)",
          url: "https://example.com/visual-qa?a=1&b=2",
          sourceId: "citation-t050-1",
        },
      },
      {
        type: "citation-reference",
        reference: {
          title: "Unresolved citation",
          diagnostic: "source destination unavailable",
        },
      },
      {
        type: "search-source-group",
        query: "deterministic visual QA",
        sources: [
          {
            title: "Search source one",
            url: "https://example.com/search/one",
            sourceId: "search-1",
          },
          {
            title: "Search source two",
            url: "https://example.com/search/two",
            sourceId: "search-2",
          },
        ],
      },
      {
        type: "image",
        altText:
          "Synthetic diagram with a deliberately descriptive alt text",
        caption:
          "Image reference caption must remain readable even without embedded bytes.",
        asset: {
          sourceId: "image-t050",
          originalName:
            "very-long-synthetic-diagram-name-for-visual-qa.png",
          mimeType: "image/png",
          byteSize: 4096,
          sha256: SHA,
          sourceCategory: "image",
        },
      },
      {
        type: "file-attachment",
        asset: {
          sourceId: "file-t050",
          originalName:
            "extremely-long-supporting-document-name-for-recursive-visual-output-quality-assurance.txt",
          mimeType: "text/plain",
          byteSize: 8192,
          sha256: SHA,
          sourceCategory: "file",
        },
      },
      {
        type: "audio-transcription",
        transcript:
          "Synthetic audio transcript with enough words to wrap across multiple lines and verify readable continuation.",
        durationMs: 123456,
        asset: {
          sourceId: "audio-t050",
          originalName: "audio-sample.ogg",
          mimeType: "audio/ogg",
          byteSize: 2048,
          sha256: SHA,
          sourceCategory: "audio",
        },
      },
      {
        type: "tool-call",
        toolName: "synthetic.visual.tool",
        callId: "call-t050",
        arguments: {
          query: "alpha",
          nested: {
            list: [1, 2, 3],
          },
        },
      },
      {
        type: "tool-result",
        toolName: "synthetic.visual.tool",
        callId: "call-t050",
        result: {
          status: "ok",
          rows: [
            { id: 1, label: "first" },
            { id: 2, label: "second" },
          ],
        },
      },
      {
        type: "deep-research",
        title: "Deep Research visual stress",
        content:
          "Research section one contains a long paragraph. ".repeat(10) +
          "\n\n## Research subsection\n\n" +
          "| Evidence | Strength |\n" +
          "| --- | ---: |\n" +
          "| synthetic-a | 0.91 |\n" +
          "| synthetic-b | 0.87 |",
        sources: [
          {
            title: "Deep source one",
            url: "https://example.com/deep/one",
            sourceId: "deep-1",
          },
          {
            title: "Deep source two",
            url: "https://example.com/deep/two",
            sourceId: "deep-2",
          },
        ],
        rawPayload: {
          providerPanel: {
            expanded: true,
            stepCount: 8,
          },
        },
      },
      {
        type: "artifact",
        artifactKind: "text-doc",
        sourceType: "synthetic-artifact",
        sourceId: "artifact-t050",
        title:
          "Long artifact title for visual rendering and preservation",
        rawPayload: {
          body:
            "Artifact raw payload preserved for full fidelity.",
        },
      },
      {
        type: "reasoning-summary",
        exposure: "provider-exposed",
        summary:
          "Provider-exposed reasoning summary only; private chain-of-thought is never requested or stored.",
        metadata: {
          visualFixture: true,
        },
      },
      {
        type: "unknown",
        sourceType: "future-provider-panel",
        raw: {
          future: true,
          label:
            "Unknown provider-exposed object retained in full fidelity output.",
        },
      },
    ],
  });

  return normalizeProviderExposedConversation({
    conversationId: "t050-adversarial-conversation",
    messages,
    nonMessageObjects: [
      {
        objectKind: "canvas",
        sourceType: "canvas",
        sourceId: "canvas-t050",
        title:
          "Canvas object with a long title for full-fidelity visual QA",
        rawPayload: {
          body:
            "Synthetic provider-exposed non-message object.",
        },
      },
    ],
    sourceExtras: {
      fixture: "T050",
      generatedAt:
        "2026-10-04T19:00:00.000Z",
    },
  });
}

export const T050_REQUIRED_VISUAL_MARKERS =
  Object.freeze([
    "Prompt 24 timestamp",
    "Adversarial final prompt",
    "Consecutive assistant continuation",
    "Supplementary Unicode survives",
    "Visual QA source with parentheses",
    "Deep Research visual stress",
    "Long artifact title",
  ]);
