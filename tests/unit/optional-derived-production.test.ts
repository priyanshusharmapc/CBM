import {
  readFileSync,
  readdirSync,
} from "node:fs";

import {
  describe,
  expect,
  it,
} from "vitest";

import {
  generateAndPersistOptionalDerivedOutputs,
} from "../../src/application/optional-derived-production.js";
import type {
  ProductionArchiveRuntime,
} from "../../src/application/production-archive-runtime.js";
import {
  normalizeProviderExposedConversation,
  serializeNormalizedConversation,
} from "../../src/domain/normalized-content.js";
import {
  FileSystemAccessArchiveAdapter,
} from "../../src/filesystem/file-system-access.js";
import {
  renderCanonicalMarkdown,
} from "../../src/render/canonical-markdown.js";
import {
  NORMALIZED_CONVERSATION_FILENAME,
} from "../../src/render/raw-normalized-baseline.js";
import type {
  OfflineReaderVendors,
} from "../../src/render/offline-reader.js";
import {
  MemoryFileSystemAccess,
} from "../helpers/memory-file-system-access.js";

function vendors():
  OfflineReaderVendors {
  const fontDirectory =
    "node_modules/katex/dist/fonts";
  return Object.freeze({
    dompurifyJavaScript:
      readFileSync(
        "node_modules/dompurify/dist/purify.min.js",
        "utf8",
      ),
    katexJavaScript:
      readFileSync(
        "node_modules/katex/dist/katex.min.js",
        "utf8",
      ),
    katexStylesheet:
      readFileSync(
        "node_modules/katex/dist/katex.min.css",
        "utf8",
      ),
    katexWoff2:
      Object.freeze(
        readdirSync(
          fontDirectory,
        )
          .filter((name) =>
            name.endsWith(".woff2"),
          )
          .sort()
          .map(
            (filename) =>
              Object.freeze({
                filename,
                bytes:
                  new Uint8Array(
                    readFileSync(
                      fontDirectory +
                        "/" +
                        filename,
                    ),
                  ),
              }),
          ),
      ),
  });
}

async function writeText(
  filesystem:
    FileSystemAccessArchiveAdapter,
  path: string,
  text: string,
): Promise<void> {
  const parent =
    path.includes("/")
      ? path.slice(
          0,
          path.lastIndexOf("/"),
        )
      : "";
  if (parent.length > 0) {
    await filesystem.ensureDirectory(
      parent,
    );
  }
  await filesystem.writeChunks(
    path,
    [
      new TextEncoder().encode(
        text,
      ),
    ],
  );
}

async function readText(
  filesystem:
    FileSystemAccessArchiveAdapter,
  path: string,
): Promise<string> {
  const chunks: Uint8Array[] = [];
  for await (
    const chunk of
      filesystem.readChunks(path)
  ) {
    chunks.push(chunk.slice());
  }
  const length =
    chunks.reduce(
      (sum, chunk) =>
        sum + chunk.byteLength,
      0,
    );
  const bytes =
    new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(
    bytes,
  );
}

describe(
  "optional derived production orchestration",
  () => {
    it(
      "publishes only verified Derived outputs while preserving canonical authority and Index bytes",
      async () => {
        const memory =
          new MemoryFileSystemAccess();
        const filesystem =
          new FileSystemAccessArchiveAdapter(
            memory.root,
          );
        const conversation =
          normalizeProviderExposedConversation({
            conversationId:
              "conv-derived-production",
            messages: [
              {
                messageId: "m-user",
                sourceRole: "user",
                content: [
                  {
                    type: "text",
                    text:
                      "Generate a local reader. Authorization: Bearer derived-secret-123456789 operator@example.com",
                  },
                ],
              },
              {
                messageId:
                  "m-assistant",
                sourceRole:
                  "assistant",
                content: [
                  {
                    type: "text",
                    text:
                      "Reader response with $x^2$.",
                  },
                  {
                    type: "file-attachment",
                    asset: { sourceId: "file-fakeattach-pdf", providerId: "file-fakeattach-pdf", originalName: "fake-invoice.pdf", mimeType: "application/pdf", sourceCategory: "file" },
                  },
                ],
              },
            ],
          });
        const root =
          "General/Derived Production";
        const standard =
          renderCanonicalMarkdown({
            conversation,
            profile:
              "standard",
            title:
              "Derived Production",
          });
        const full =
          renderCanonicalMarkdown({
            conversation,
            profile:
              "full-fidelity",
            title:
              "Derived Production",
          });
        await writeText(
          filesystem,
          root +
            "/" +
            NORMALIZED_CONVERSATION_FILENAME,
          serializeNormalizedConversation(
            conversation,
          ) + "\n",
        );
        await writeText(
          filesystem,
          root +
            "/Conversation.md",
          standard,
        );
        await writeText(
          filesystem,
          root +
            "/Conversation - Full Fidelity.md",
          full,
        );
        await writeText(
          filesystem,
          "Index/Index.sqlite",
          "canonical-index-sentinel",
        );

        let indexHashReads = 0;
        let leaseAssertions = 0;
        const runtime =
          {
            filesystem,
            rootHandle:
              memory.root,
            archiveUuid:
              "archive-derived-production",
            worker: {
              client: {
                async hierarchy() {
                  return [
                    {
                      node_key:
                        "conversation:conv-derived-production",
                      parent_key:
                        null,
                      node_type:
                        "conversation",
                      canonical_id:
                        "conv-derived-production",
                      display_name:
                        "Derived Production",
                      canonical_relpath:
                        root + "/",
                      sort_key: "1",
                    },
                  ];
                },
                async productionConversationState(
                  conversationId:
                    string,
                ) {
                  expect(
                    conversationId,
                  ).toBe(
                    "conv-derived-production",
                  );
                  return {
                    conversationId,
                    projectId: null,
                    displayTitle:
                      "Derived Production",
                    canonicalRelpath:
                      root + "/",
                    sourceScope:
                      "general",
                    currentRevision: 1,
                    currentRawSha256:
                      null,
                    currentNormalizedSha256:
                      null,
                    completenessState:
                      "COMPLETE",
                    status: "ACTIVE",
                    sourceFingerprint:
                      null,
                    sourceClass: null,
                    sourceObservedAt:
                      null,
                    rawRelpath: null,
                    messageCount: 2,
                    exchangeCount: 1,
                    assetCount: 0,
                    metrics: {
                      syncChecks: 0,
                      increments: 0,
                      repairs: 0,
                      rejectedCandidates:
                        0,
                    },
                  };
                },
                async productionConversationAttachments() {
                  // R8: a provider-identified attachment row; null fallback alias must be skipped.
                  return [{ assetId: "provider:file-fakeattach-pdf", providerId: "file-fakeattach-pdf", fallbackIdentity: null, relpath: "General/Derived Production/Attachments/file-fakeattach-pdf-fake-invoice.pdf" }];
                },
              },
            },
            async currentIndexSha256() {
              indexHashReads += 1;
              return "ab".repeat(
                32,
              );
            },
            createCoordinator(
              operationId: string,
              observeAcceptedBase:
                () => Promise<{
                  readonly baseRevision:
                    number | null;
                  readonly baseRawSha256:
                    string | null;
                  readonly baseIndexSha256:
                    string | null;
                }>,
            ) {
              expect(
                operationId,
              ).toContain(
                "derived",
              );
              return {
                version:
                  "archive-mutation-coordinator-1",
                archiveUuid:
                  "archive-derived-production",
                ownerId:
                  "test-owner",
                async runExclusive(
                  expectedBase: {
                    readonly baseRevision:
                      number | null;
                    readonly baseRawSha256:
                      string | null;
                    readonly baseIndexSha256:
                      string | null;
                  },
                  action: (
                    context: {
                      assertHeld():
                        Promise<void>;
                    },
                  ) => Promise<unknown>,
                ) {
                  expect(
                    await observeAcceptedBase(),
                  ).toEqual(
                    expectedBase,
                  );
                  return action({
                    async assertHeld() {
                      leaseAssertions +=
                        1;
                    },
                  });
                },
              };
            },
          } as unknown as
            ProductionArchiveRuntime;

        const result =
          await generateAndPersistOptionalDerivedOutputs({
            runtime,
            operationId:
              "derived-test-operation",
            vendors:
              vendors(),
          });

        expect(
          result.verification
            .disposition,
        ).not.toBe("fail");
        expect(
          result
            .canonicalMutationAllowed,
        ).toBe(false);
        expect(
          result
            .indexMutationAllowed,
        ).toBe(false);
        expect(
          result
            .upgradesCanonicalCompleteness,
        ).toBe(false);
        expect(
          indexHashReads,
        ).toBeGreaterThanOrEqual(2);
        expect(
          leaseAssertions,
        ).toBeGreaterThan(2);

        for (const path of [
          "Derived/Offline Reader/index.html",
          "Derived/Offline Reader/reader-data.json",
          "Derived/Offline Reader/reader-manifest.json",
          "Derived/Redacted Share Copy/conv-derived-production/Redacted Share Copy.md",
          "Derived/Redacted Share Copy/conv-derived-production/redacted-share-copy-manifest.json",
          "Derived/OPTIONAL_DERIVED_VERIFICATION.json",
        ]) {
          await expect(
            filesystem.fileExists(
              path,
            ),
          ).resolves.toBe(true);
        }

        // Spec 05 43.10: the index carries the list and search data; each
        // conversation's content is its own on-demand data file.
        const indexText = await readText(filesystem, "Derived/Offline Reader/reader-data.json");
        const readerIndex = JSON.parse(indexText) as { conversations: { canonicalConversationId: string; dataFile: string }[] };
        expect(readerIndex.conversations.map((entry) => entry.canonicalConversationId)).toEqual(["conv-derived-production"]);
        expect(Object.keys(readerIndex.conversations[0]!)).not.toContain("attachments");
        expect(Object.keys(readerIndex.conversations[0]!)).not.toContain("display");
        expect(indexText).not.toContain("reader-math");
        expect(readerIndex.conversations[0]!.dataFile).toMatch(/^data\/c-[0-9a-f]{32}\.js$/u);
        // Small local decoder: the data file is "...CBM_READER_DATA[id]=<json>;".
        const dataText = await readText(filesystem, "Derived/Offline Reader/" + readerIndex.conversations[0]!.dataFile);
        const readerData = JSON.parse(dataText.slice(dataText.indexOf("]=") + 2, dataText.lastIndexOf(";"))) as { attachments: { name: string; archiveRelativePath: string | null; onActivePath: boolean }[]; display: { standardHtml: string } };
        expect(readerData.attachments.map((a) => [a.name, a.archiveRelativePath, a.onActivePath])).toEqual([
          ["fake-invoice.pdf", "General/Derived Production/Attachments/file-fakeattach-pdf-fake-invoice.pdf", true],
        ]);
        expect(readerData.display.standardHtml).toContain("reader-math");
        const redacted =
          await readText(
            filesystem,
            "Derived/Redacted Share Copy/conv-derived-production/Redacted Share Copy.md",
          );
        expect(
          redacted,
        ).not.toContain(
          "operator@example.com",
        );
        expect(
          redacted,
        ).not.toContain(
          "derived-secret",
        );

        expect(
          await readText(
            filesystem,
            root +
              "/Conversation.md",
          ),
        ).toBe(standard);
        expect(
          await readText(
            filesystem,
            "Index/Index.sqlite",
          ),
        ).toBe(
          "canonical-index-sentinel",
        );
      },
    );
  },
);
