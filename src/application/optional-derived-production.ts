import {
  parseNormalizedConversation,
  type NormalizedConversation,
  type NormalizedJsonObject,
} from "../domain/normalized-content.js";
import type {
  ArchiveFileSystem,
} from "../filesystem/file-system-access.js";
import {
  serializeCanonicalJson,
} from "../ingest/canonical-candidate.js";
import {
  generateOfflineReader,
  type OfflineReaderResult,
  type OfflineReaderVendors,
} from "../render/offline-reader.js";
import {
  generateRedactedShareCopy,
  type DerivedFile,
  type RedactedShareCopyResult,
} from "../render/redacted-share-copy.js";
import {
  NORMALIZED_CONVERSATION_FILENAME,
} from "../render/raw-normalized-baseline.js";
import {
  verifyOptionalDerivedOutputs,
  type CanonicalOptionalSource,
  type OptionalDerivedOutputVerificationResult,
} from "../verify/optional-derived-output-verifier.js";
import type {
  ProductionArchiveRuntime,
} from "./production-archive-runtime.js";

declare const __CBM_DOMPURIFY_JS__: string;
declare const __CBM_KATEX_JS__: string;
declare const __CBM_KATEX_CSS__: string;
declare const __CBM_KATEX_FONTS_BASE64__: string;

export const OPTIONAL_DERIVED_PRODUCTION_VERSION =
  "optional-derived-production-1" as const;

export const OPTIONAL_DERIVED_VERIFICATION_PATH =
  "Derived/OPTIONAL_DERIVED_VERIFICATION.json" as const;

interface BundledFontRecord {
  readonly filename: string;
  readonly base64: string;
}

export interface OptionalDerivedProductionResult {
  readonly version:
    typeof OPTIONAL_DERIVED_PRODUCTION_VERSION;
  readonly reader: OfflineReaderResult;
  readonly shareCopies:
    readonly RedactedShareCopyResult[];
  readonly verification:
    OptionalDerivedOutputVerificationResult;
  readonly artifacts:
    readonly DerivedFile[];
  readonly canonicalConversationCount:
    number;
  readonly canonicalMutationAllowed: false;
  readonly indexMutationAllowed: false;
  readonly upgradesCanonicalCompleteness: false;
}

function decodeBase64(
  value: string,
): Uint8Array {
  const binary = atob(value);
  const bytes =
    new Uint8Array(binary.length);
  for (
    let index = 0;
    index < binary.length;
    index += 1
  ) {
    bytes[index] =
      binary.charCodeAt(index);
  }
  return bytes;
}

export function bundledOfflineReaderVendors():
  OfflineReaderVendors {
  const records =
    JSON.parse(
      __CBM_KATEX_FONTS_BASE64__,
    ) as readonly BundledFontRecord[];
  return Object.freeze({
    dompurifyJavaScript:
      __CBM_DOMPURIFY_JS__,
    katexJavaScript:
      __CBM_KATEX_JS__,
    katexStylesheet:
      __CBM_KATEX_CSS__,
    katexWoff2:
      Object.freeze(
        records.map((record) =>
          Object.freeze({
            filename:
              record.filename,
            bytes:
              decodeBase64(
                record.base64,
              ),
          }),
        ),
      ),
  });
}

async function readBytes(
  filesystem: ArchiveFileSystem,
  relativePath: string,
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  for await (
    const chunk of
      filesystem.readChunks(
        relativePath,
      )
  ) {
    const copy = chunk.slice();
    chunks.push(copy);
    byteLength += copy.byteLength;
  }
  const bytes =
    new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function readText(
  filesystem: ArchiveFileSystem,
  relativePath: string,
): Promise<string> {
  return new TextDecoder(
    "utf-8",
    { fatal: true },
  ).decode(
    await readBytes(
      filesystem,
      relativePath,
    ),
  );
}

function withoutTrailingSlash(
  value: string,
): string {
  return value.replace(/\/+$/u, "");
}

function dirname(
  relativePath: string,
): string {
  const index =
    relativePath.lastIndexOf("/");
  return index < 0
    ? ""
    : relativePath.slice(
        0,
        index,
      );
}

async function writeFile(
  filesystem: ArchiveFileSystem,
  file: {
    readonly relativePath: string;
    readonly bytes: Uint8Array;
  },
): Promise<void> {
  const parent =
    dirname(file.relativePath);
  if (parent.length > 0) {
    await filesystem.ensureDirectory(
      parent,
    );
  }
  await filesystem.writeChunks(
    file.relativePath,
    [file.bytes],
  );
}

function verificationFile(
  verification:
    OptionalDerivedOutputVerificationResult,
): DerivedFile {
  return Object.freeze({
    relativePath:
      OPTIONAL_DERIVED_VERIFICATION_PATH,
    mediaType:
      "application/json",
    bytes:
      new TextEncoder().encode(
        serializeCanonicalJson(
          verification as unknown as
            NormalizedJsonObject,
        ) + "\n",
      ),
  });
}

async function canonicalInputs(
  runtime: ProductionArchiveRuntime,
): Promise<{
  readonly readerInputs:
    Parameters<
      typeof generateOfflineReader
    >[0]["conversations"];
  readonly sources:
    readonly CanonicalOptionalSource[];
}> {
  const hierarchy =
    await runtime.worker.client
      .hierarchy();
  const projectNames =
    new Map(
      hierarchy
        .filter(
          (row) =>
            row.node_type ===
            "project",
        )
        .map(
          (row) =>
            [
              row.canonical_id,
              row.display_name,
            ] as const,
        ),
    );

  const readerInputs:
    Parameters<
      typeof generateOfflineReader
    >[0]["conversations"][number][] =
      [];
  const sources:
    CanonicalOptionalSource[] = [];

  for (
    const row of hierarchy.filter(
      (candidate) =>
        candidate.node_type ===
        "conversation",
    )
  ) {
    const state =
      await runtime.worker.client
        .productionConversationState(
          row.canonical_id,
        );
    if (
      state === null ||
      state.currentRevision < 1
    ) {
      continue;
    }
    const root =
      withoutTrailingSlash(
        state.canonicalRelpath,
      );
    const [
      normalizedText,
      standardMarkdown,
      fullFidelityMarkdown,
      attachments,
    ] = await Promise.all([
      readText(
        runtime.filesystem,
        root +
          "/" +
          NORMALIZED_CONVERSATION_FILENAME,
      ),
      readText(
        runtime.filesystem,
        root +
          "/Conversation.md",
      ),
      readText(
        runtime.filesystem,
        root +
          "/Conversation - Full Fidelity.md",
      ),
      runtime.worker.client
        .productionConversationAttachments(
          state.conversationId,
        ),
    ]);
    const conversation:
      NormalizedConversation =
      parseNormalizedConversation(
        normalizedText,
      );

    const attachmentLinks:
      {
        readonly sourceId: string;
        readonly archiveRelativePath:
          string;
      }[] = [];
    const seenLinks =
      new Set<string>();
    for (const attachment of attachments) {
      for (
        const alias of [
          attachment.assetId,
          attachment.providerId,
          attachment.fallbackIdentity,
        ]
      ) {
        if (
          alias === null ||
          alias.length === 0 ||
          seenLinks.has(alias)
        ) {
          continue;
        }
        seenLinks.add(alias);
        attachmentLinks.push(
          Object.freeze({
            sourceId: alias,
            archiveRelativePath:
              attachment.relpath,
          }),
        );
      }
    }

    readerInputs.push(
      Object.freeze({
        conversationId:
          state.conversationId,
        projectId:
          state.projectId,
        projectTitle:
          state.projectId === null
            ? null
            : projectNames.get(
                state.projectId,
              ) ??
              state.projectId,
        title:
          state.displayTitle,
        standardMarkdown,
        fullFidelityMarkdown,
        conversation,
        attachmentLinks:
          Object.freeze(
            attachmentLinks,
          ),
      }),
    );
    sources.push(
      Object.freeze({
        conversation,
        standardMarkdown,
        fullFidelityMarkdown,
      }),
    );
  }

  return Object.freeze({
    readerInputs:
      Object.freeze(readerInputs),
    sources:
      Object.freeze(sources),
  });
}

function allArtifacts(
  reader: OfflineReaderResult,
  shareCopies:
    readonly RedactedShareCopyResult[],
): readonly DerivedFile[] {
  return Object.freeze(
    [
      ...reader.files,
      ...shareCopies.flatMap(
        (copy) => copy.files,
      ),
    ].sort((left, right) =>
      left.relativePath.localeCompare(
        right.relativePath,
      ),
    ),
  );
}

export async function generateAndPersistOptionalDerivedOutputs(
  input: {
    readonly runtime:
      ProductionArchiveRuntime;
    readonly operationId: string;
    readonly vendors?:
      OfflineReaderVendors;
  },
): Promise<OptionalDerivedProductionResult> {
  const baseIndexSha256 =
    await input.runtime
      .currentIndexSha256();
  const canonical =
    await canonicalInputs(
      input.runtime,
    );
  const vendors =
    input.vendors ??
    bundledOfflineReaderVendors();
  const reader =
    generateOfflineReader({
      conversations:
        canonical.readerInputs,
      vendors,
    });
  const shareCopies =
    Object.freeze(
      canonical.sources.map(
        (source) =>
          generateRedactedShareCopy({
            conversationId:
              source.conversation
                .conversationId,
            acceptedMarkdown: [
              {
                role:
                  "standard-markdown",
                text:
                  source.standardMarkdown,
              },
              {
                role:
                  "full-fidelity-markdown",
                text:
                  source.fullFidelityMarkdown,
              },
            ],
          }),
      ),
    );
  const artifacts =
    allArtifacts(
      reader,
      shareCopies,
    );
  const producerVerification =
    verifyOptionalDerivedOutputs({
      canonicalSources:
        canonical.sources,
      optionalArtifacts:
        artifacts,
    });
  if (
    producerVerification.disposition ===
    "fail"
  ) {
    throw new Error(
      "T041 rejected generated optional derived outputs before publication",
    );
  }
  let publishedVerification =
    producerVerification;

  const expectedBase =
    Object.freeze({
      baseRevision: null,
      baseRawSha256: null,
      baseIndexSha256,
    });
  const coordinator =
    input.runtime.createCoordinator(
      input.operationId,
      async () =>
        Object.freeze({
          baseRevision: null,
          baseRawSha256: null,
          baseIndexSha256:
            await input.runtime
              .currentIndexSha256(),
        }),
    );
  await coordinator.runExclusive(
    expectedBase,
    async (context) => {
      await context.assertHeld();
      const derivedDirectory =
        await input.runtime.rootHandle
          .getDirectoryHandle(
            "Derived",
            { create: true },
          );
      try {
        await derivedDirectory
          .removeEntry(
            "OPTIONAL_DERIVED_VERIFICATION.json",
          );
      } catch (error) {
        const errorName =
          typeof error === "object" &&
          error !== null &&
          "name" in error &&
          typeof (
            error as {
              readonly name?: unknown;
            }
          ).name === "string"
            ? (
                error as {
                  readonly name: string;
                }
              ).name
            : "";
        if (
          errorName !==
          "NotFoundError"
        ) {
          throw error;
        }
      }
      for (
        const subtree of [
          "Offline Reader",
          "Redacted Share Copy",
        ]
      ) {
        try {
          await derivedDirectory
            .removeEntry(
              subtree,
              { recursive: true },
            );
        } catch (error) {
          const errorName =
            typeof error === "object" &&
            error !== null &&
            "name" in error &&
            typeof (
              error as {
                readonly name?: unknown;
              }
            ).name === "string"
              ? (
                  error as {
                    readonly name: string;
                  }
                ).name
              : "";
          if (
            errorName !==
            "NotFoundError"
          ) {
            throw error;
          }
        }
      }
      await context.assertHeld();
      for (const artifact of artifacts) {
        await writeFile(
          input.runtime.filesystem,
          artifact,
        );
        await context.assertHeld();
      }
      const readback =
        await Promise.all(
          artifacts.map(
            async (artifact) =>
              Object.freeze({
                relativePath:
                  artifact.relativePath,
                bytes:
                  await readBytes(
                    input.runtime
                      .filesystem,
                    artifact
                      .relativePath,
                  ),
              }),
          ),
        );
      const readbackVerification =
        verifyOptionalDerivedOutputs({
          canonicalSources:
            canonical.sources,
          optionalArtifacts:
            readback,
        });
      if (
        readbackVerification
          .disposition === "fail"
      ) {
        throw new Error(
          "T041 rejected persisted optional derived outputs during readback verification",
        );
      }
      publishedVerification =
        readbackVerification;
      await writeFile(
        input.runtime.filesystem,
        verificationFile(
          publishedVerification,
        ),
      );
      await context.assertHeld();
    },
  );

  return Object.freeze({
    version:
      OPTIONAL_DERIVED_PRODUCTION_VERSION,
    reader,
    shareCopies,
    verification:
      publishedVerification,
    artifacts,
    canonicalConversationCount:
      canonical.sources.length,
    canonicalMutationAllowed:
      false as const,
    indexMutationAllowed:
      false as const,
    upgradesCanonicalCompleteness:
      false as const,
  });
}
