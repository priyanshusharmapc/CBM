import { readFileSync, readdirSync } from "node:fs";

import { normalizeProviderExposedConversation } from "../../src/domain/normalized-content.js";
import { renderCanonicalMarkdown } from "../../src/render/canonical-markdown.js";
import type {
  OfflineReaderConversationInput,
  OfflineReaderVendors,
} from "../../src/render/offline-reader.js";
import type { RenderPresentation } from "../../src/render/presentation.js";

/** Synthetic data only: nothing here comes from a real account. */

const ONE_PIXEL_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

export const SYNTHETIC_IMAGE_ARCHIVE_PATH =
  "General/Chart talk/Attachments/chart.png";

export const SYNTHETIC_ALTERNATE_BRANCH_MARKER =
  "ALTERNATE-BRANCH-MARKER-7731";

export const SYNTHETIC_MATH_TITLE = "Math lesson";
export const SYNTHETIC_IMAGE_TITLE = "Chart talk";
export const SYNTHETIC_BRANCH_TITLE = "Branchy chat";

export function readerVendors(): OfflineReaderVendors {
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
        bytes: new Uint8Array(readFileSync(`${fontDir}/${filename}`)),
      })),
  };
}

export interface SyntheticReaderArchive {
  readonly inputs: readonly OfflineReaderConversationInput[];
  /** Archive-relative path -> bytes for stored attachments. */
  readonly attachmentFiles: ReadonlyMap<string, Uint8Array>;
}

function both(
  conversation: ReturnType<typeof normalizeProviderExposedConversation>,
  title: string,
  presentation?: RenderPresentation,
): { standard: string; full: string } {
  const extra = presentation === undefined ? {} : { presentation };
  return {
    standard: renderCanonicalMarkdown({
      conversation,
      profile: "standard",
      title,
      ...extra,
    }),
    full: renderCanonicalMarkdown({
      conversation,
      profile: "full-fidelity",
      title,
      ...extra,
    }),
  };
}

function bulk(index: number): OfflineReaderConversationInput {
  const id = `conv-bulk-${String(index).padStart(4, "0")}`;
  const title = `Bulk conversation ${String(index).padStart(4, "0")}`;
  const paragraph =
    "The quick brown fox jumps over the lazy dog while considering archive number " +
    String(index) +
    ". ";
  const conversation = normalizeProviderExposedConversation({
    conversationId: id,
    messages: [
      {
        messageId: `${id}-u`,
        sourceRole: "user",
        content: [
          {
            type: "text",
            text: `Bulk prompt ${String(index)}: ${paragraph.repeat(3)}`,
          },
        ],
      },
      {
        messageId: `${id}-a`,
        sourceRole: "assistant",
        content: [
          {
            type: "text",
            text:
              `Bulk answer ${String(index)}.\n\n` +
              `${paragraph.repeat(12)}\n\n- one\n- two\n- three\n\n` +
              `${paragraph.repeat(12)}`,
          },
        ],
      },
    ],
  });
  const markdown = both(conversation, title);
  return {
    conversationId: id,
    projectId: index % 5 === 0 ? "project-bulk" : null,
    projectTitle: index % 5 === 0 ? "Bulk project" : null,
    title,
    standardMarkdown: markdown.standard,
    fullFidelityMarkdown: markdown.full,
    conversation,
  };
}

/**
 * count >= 3 gives the three special conversations (math, image attachment,
 * branchy chat) followed by plain bulk conversations.
 */
export function syntheticReaderArchive(
  count: number,
): SyntheticReaderArchive {
  const inputs: OfflineReaderConversationInput[] = [];
  const attachmentFiles = new Map<string, Uint8Array>();

  const math = normalizeProviderExposedConversation({
    conversationId: "conv-math",
    messages: [
      {
        messageId: "math-u",
        sourceRole: "user",
        content: [{ type: "text", text: "Explain the integral of x." }],
      },
      {
        messageId: "math-a",
        sourceRole: "assistant",
        content: [
          {
            type: "text",
            text:
              "The area is $x^2$ for the square.\n\n$$\\int_0^1 x\\,dx = \\frac{1}{2}$$",
          },
        ],
      },
    ],
  });
  const mathMarkdown = both(math, SYNTHETIC_MATH_TITLE);
  inputs.push({
    conversationId: "conv-math",
    projectId: null,
    projectTitle: null,
    title: SYNTHETIC_MATH_TITLE,
    standardMarkdown: mathMarkdown.standard,
    fullFidelityMarkdown: mathMarkdown.full,
    conversation: math,
  });

  const image = normalizeProviderExposedConversation({
    conversationId: "conv-image",
    messages: [
      {
        messageId: "img-u",
        sourceRole: "user",
        content: [{ type: "text", text: "Show me the chart." }],
      },
      {
        messageId: "img-a",
        sourceRole: "assistant",
        content: [
          {
            type: "image",
            altText: "synthetic chart",
            asset: {
              sourceId: "img-1",
              providerId: "file-img1",
              originalName: "chart.png",
              mimeType: "image/png",
              sha256: "cd".repeat(32),
              sourceCategory: "image",
            },
          },
        ],
      },
    ],
  });
  const imageMarkdown = both(image, SYNTHETIC_IMAGE_TITLE, {
    assets: new Map([
      [
        "file-img1",
        {
          relpath: "Attachments/chart.png",
          originalName: "chart.png",
          mimeType: "image/png",
          byteSize: 68,
          sha256: "cd".repeat(32),
        },
      ],
    ]),
  });
  attachmentFiles.set(
    SYNTHETIC_IMAGE_ARCHIVE_PATH,
    new Uint8Array(Buffer.from(ONE_PIXEL_PNG_BASE64, "base64")),
  );
  inputs.push({
    conversationId: "conv-image",
    projectId: "project-art",
    projectTitle: "Art project",
    title: SYNTHETIC_IMAGE_TITLE,
    standardMarkdown: imageMarkdown.standard,
    fullFidelityMarkdown: imageMarkdown.full,
    conversation: image,
    attachmentLinks: [
      { sourceId: "img-1", archiveRelativePath: SYNTHETIC_IMAGE_ARCHIVE_PATH },
      {
        sourceId: "file-img1",
        archiveRelativePath: SYNTHETIC_IMAGE_ARCHIVE_PATH,
      },
    ],
  });

  const branchy = normalizeProviderExposedConversation({
    conversationId: "conv-branchy",
    sourceExtras: {
      branchTree: {
        currentNodeId: "c",
        activePathNodeIds: ["a", "c"],
        nodes: [
          { id: "a", parentId: null, childIds: ["c", "d"] },
          { id: "c", parentId: "a", childIds: [] },
          { id: "d", parentId: "a", childIds: [] },
        ],
      },
    },
    messages: [
      {
        messageId: "m-off",
        sourceRole: "user",
        content: [{ type: "text", text: SYNTHETIC_ALTERNATE_BRANCH_MARKER }],
        sourceExtras: { sourceNodeId: "d" },
      },
      {
        messageId: "m-user",
        sourceRole: "user",
        content: [{ type: "text", text: "Which path is active?" }],
        sourceExtras: { sourceNodeId: "a" },
      },
      {
        messageId: "m-assistant",
        sourceRole: "assistant",
        content: [{ type: "text", text: "The active path continues here." }],
        sourceExtras: { sourceNodeId: "c" },
      },
    ],
  });
  const branchMarkdown = both(branchy, SYNTHETIC_BRANCH_TITLE);
  inputs.push({
    conversationId: "conv-branchy",
    projectId: null,
    projectTitle: null,
    title: SYNTHETIC_BRANCH_TITLE,
    standardMarkdown: branchMarkdown.standard,
    fullFidelityMarkdown: branchMarkdown.full,
    conversation: branchy,
  });

  for (let index = 0; inputs.length < count; index += 1) {
    inputs.push(bulk(index));
  }
  return { inputs, attachmentFiles };
}
