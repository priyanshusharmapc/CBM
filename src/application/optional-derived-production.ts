import {
  conversationIdentity,
} from "../domain/identity.js";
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
  generateOfflineReaderYielding,
  OFFLINE_READER_DIRECTORY,
  offlineReaderConversationDataPath,
  readOfflineReaderInputKey,
  yieldToEventLoop,
  type OfflineReaderConversationInput,
  type OfflineReaderReusableConversation,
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
  verifyOptionalDerivedOutputsYielding,
  type CanonicalOptionalSource,
  type OptionalDerivedOutputVerificationResult,
} from "../verify/optional-derived-output-verifier.js";

const FAILING_CHECK_ID_LIMIT = 5;

/** T041 rejection. The message and `failingCheckIds` name checks, never their detail text. */
export class OptionalDerivedVerificationError extends Error {
  readonly failingCheckIds: readonly string[];

  constructor(
    summary: string,
    checkIds: readonly string[],
  ) {
    const failingCheckIds = checkIds.slice(0, FAILING_CHECK_ID_LIMIT);
    super(
      failingCheckIds.length === 0
        ? summary
        : summary + ": " + failingCheckIds.join(", "),
    );
    this.name = "OptionalDerivedVerificationError";
    this.failingCheckIds = Object.freeze(failingCheckIds);
  }
}

export function derivedFailureWorkflowText(
  automatic: boolean,
  canonicalStatus: string,
  error: unknown,
): string {
  const message =
    error instanceof Error ? error.message : String(error);
  return automatic
    ? canonicalStatus +
        " Offline Reader generation failed (derived output only; the archive is unchanged): " +
        message
    : "Derived output generation failed without changing canonical archive authority: " +
        message;
}

function verificationRejection(
  summary: string,
  result: OptionalDerivedOutputVerificationResult,
): OptionalDerivedVerificationError {
  return new OptionalDerivedVerificationError(
    summary,
    result.checks
      .filter((item) => item.disposition === "fail")
      .map((item) => item.id),
  );
}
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

/** Verification record for a reader-only (scope "reader") generation. */
export const OFFLINE_READER_VERIFICATION_PATH =
  "Derived/Offline Reader/reader-verification.json" as const;

export interface OfflineReaderSyncReport {
  readonly written: readonly string[];
  readonly unchanged: number;
  readonly removed: readonly string[];
}

interface BundledFontRecord {
  readonly filename: string;
  readonly base64: string;
}

export interface OptionalDerivedProductionResult {
  readonly version:
    typeof OPTIONAL_DERIVED_PRODUCTION_VERSION;
  /** Null when the Offline Reader setting is off. */
  readonly reader: OfflineReaderResult | null;
  readonly readerSync: OfflineReaderSyncReport | null;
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
  if (chunks.length === 1) {
    return chunks[0]!;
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
  relativePath: string,
): DerivedFile {
  return Object.freeze({
    relativePath,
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
    readonly OfflineReaderConversationInput[];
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
    OfflineReaderConversationInput[] =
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
  reader: OfflineReaderResult | null,
  shareCopies:
    readonly RedactedShareCopyResult[],
): readonly DerivedFile[] {
  return Object.freeze(
    [
      ...(reader?.files ?? []),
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

function bytesEqual(
  left: Uint8Array,
  right: Uint8Array,
): boolean {
  if (left.byteLength !== right.byteLength) {
    return false;
  }
  for (
    let index = 0;
    index < left.byteLength;
    index += 1
  ) {
    if (left[index] !== right[index]) {
      return false;
    }
  }
  return true;
}

function isReaderPath(
  relativePath: string,
): boolean {
  return relativePath.startsWith(
    OFFLINE_READER_DIRECTORY + "/",
  );
}

async function listFilesRecursively(
  filesystem: ArchiveFileSystem,
  directory: string,
): Promise<readonly string[]> {
  if (
    !(await filesystem.directoryExists(
      directory,
    ))
  ) {
    return [];
  }
  const found: string[] = [];
  for (
    const entry of await filesystem
      .listDirectory(directory)
  ) {
    const path =
      directory + "/" + entry.name;
    if (entry.kind === "directory") {
      found.push(
        ...(await listFilesRecursively(
          filesystem,
          path,
        )),
      );
    } else {
      found.push(path);
    }
  }
  return found;
}

/**
 * Brings Derived/Offline Reader to exactly the generated file set. A file is
 * written only when its bytes differ from what is on disk, so a run rewrites
 * only the changed conversations' data files. Files in the reader directory
 * that are no longer part of the set (removed conversations, files of an
 * older reader version) are deleted. Only paths inside the reader directory
 * are ever written or removed.
 */
async function syncOfflineReaderFiles(
  filesystem: ArchiveFileSystem,
  files: readonly DerivedFile[],
  assertHeld: () => Promise<void>,
  keepPaths: ReadonlySet<string>,
): Promise<OfflineReaderSyncReport> {
  const written: string[] = [];
  let unchanged = 0;
  const wanted = new Set<string>();
  for (const file of files) {
    if (!isReaderPath(file.relativePath)) {
      throw new Error(
        "offline reader sync refused a path outside the reader directory: " +
          file.relativePath,
      );
    }
    wanted.add(file.relativePath);
    const existing =
      (await filesystem.fileExists(
        file.relativePath,
      ))
        ? await readBytes(
            filesystem,
            file.relativePath,
          )
        : null;
    if (
      existing !== null &&
      bytesEqual(existing, file.bytes)
    ) {
      unchanged += 1;
      continue;
    }
    await writeFile(filesystem, file);
    written.push(file.relativePath);
    await assertHeld();
  }
  const removed: string[] = [];
  for (
    const path of await listFilesRecursively(
      filesystem,
      OFFLINE_READER_DIRECTORY,
    )
  ) {
    if (
      !isReaderPath(path) ||
      wanted.has(path) ||
      keepPaths.has(path)
    ) {
      continue;
    }
    if (await filesystem.removeFile(path)) {
      removed.push(path);
      await assertHeld();
    }
  }
  // Directories emptied by the sweep go too (deepest first); a directory
  // that still holds anything is left alone by removeEmptyDirectory.
  const emptied = new Set<string>();
  for (const path of removed) {
    let parent = dirname(path);
    while (
      parent.length >
        OFFLINE_READER_DIRECTORY.length &&
      isReaderPath(parent + "/")
    ) {
      emptied.add(parent);
      parent = dirname(parent);
    }
  }
  for (
    const directory of [...emptied].sort(
      (left, right) =>
        right.length - left.length,
    )
  ) {
    await filesystem.removeEmptyDirectory?.(
      directory,
    );
  }
  return Object.freeze({
    written: Object.freeze(written),
    unchanged,
    removed: Object.freeze(removed),
  });
}

async function reusableConversations(
  filesystem: ArchiveFileSystem,
  canonicalIds: readonly string[],
): Promise<
  ReadonlyMap<
    string,
    OfflineReaderReusableConversation
  >
> {
  const reusable = new Map<
    string,
    OfflineReaderReusableConversation
  >();
  for (const id of canonicalIds) {
    const path =
      offlineReaderConversationDataPath(
        id,
      );
    if (!(await filesystem.fileExists(path))) {
      continue;
    }
    const script = await readBytes(
      filesystem,
      path,
    );
    const key =
      readOfflineReaderInputKey(script);
    if (key !== null) {
      reusable.set(
        id,
        Object.freeze({
          inputSha256: key,
          script,
        }),
      );
    }
  }
  return reusable;
}

async function removeDerivedEntry(
  derivedDirectory: {
    removeEntry(
      name: string,
      options?: { recursive?: boolean },
    ): Promise<void>;
  },
  name: string,
  recursive: boolean,
): Promise<void> {
  try {
    await derivedDirectory.removeEntry(
      name,
      recursive ? { recursive: true } : {},
    );
  } catch (error) {
    const errorName =
      typeof error === "object" &&
      error !== null &&
      "name" in error &&
      typeof (
        error as { readonly name?: unknown }
      ).name === "string"
        ? (error as { readonly name: string })
            .name
        : "";
    if (errorName !== "NotFoundError") {
      throw error;
    }
  }
}

export async function generateAndPersistOptionalDerivedOutputs(
  input: {
    readonly runtime:
      ProductionArchiveRuntime;
    readonly operationId: string;
    readonly vendors?:
      OfflineReaderVendors;
    /**
     * "all" (default) regenerates the Redacted Share Copies and the
     * Offline Reader. "reader" regenerates only the Offline Reader and
     * records its verification beside it.
     */
    readonly scope?: "all" | "reader";
    /**
     * outputs.offlineReader setting (default true). When false no Offline
     * Reader is generated, rewritten or deleted.
     */
    readonly offlineReader?: boolean;
    /**
     * Keep the data file of every conversation whose inputs are unchanged
     * instead of rendering it again (automatic generation after a run).
     * Regenerate leaves this off so every file is rebuilt.
     */
    readonly reuseUnchanged?: boolean;
  },
): Promise<OptionalDerivedProductionResult> {
  const scope = input.scope ?? "all";
  const readerEnabled =
    input.offlineReader ?? true;
  if (scope === "reader" && !readerEnabled) {
    // Nothing to generate and nothing to touch: the Settings switch is off.
    return Object.freeze({
      version:
        OPTIONAL_DERIVED_PRODUCTION_VERSION,
      reader: null,
      readerSync: null,
      shareCopies: Object.freeze([]),
      verification:
        verifyOptionalDerivedOutputs({
          canonicalSources: [],
          optionalArtifacts: [],
        }),
      artifacts: Object.freeze([]),
      canonicalConversationCount: 0,
      canonicalMutationAllowed:
        false as const,
      indexMutationAllowed:
        false as const,
      upgradesCanonicalCompleteness:
        false as const,
    });
  }
  const includeShareCopies =
    scope === "all";
  const baseIndexSha256 =
    await input.runtime
      .currentIndexSha256();
  const canonical =
    await canonicalInputs(
      input.runtime,
    );
  const vendors =
    input.vendors ??
    (readerEnabled
      ? bundledOfflineReaderVendors()
      : undefined);
  const reuse =
    readerEnabled &&
    input.reuseUnchanged === true
      ? await reusableConversations(
          input.runtime.filesystem,
          canonical.readerInputs.map(
            (item) =>
              conversationIdentity(
                item.conversationId,
              ).id,
          ),
        )
      : undefined;
  const reader =
    readerEnabled && vendors !== undefined
      ? await generateOfflineReaderYielding({
          conversations:
            canonical.readerInputs,
          vendors,
          ...(reuse === undefined
            ? {}
            : { reuse }),
        })
      : null;
  const shareCopies =
    Object.freeze(
      includeShareCopies
        ? canonical.sources.map(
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
          )
        : [],
    );
  const artifacts =
    allArtifacts(
      reader,
      shareCopies,
    );
  const producerVerification =
    await verifyOptionalDerivedOutputsYielding(
      {
        canonicalSources:
          canonical.sources,
        optionalArtifacts:
          artifacts,
      },
      yieldToEventLoop,
    );
  if (
    producerVerification.disposition ===
    "fail"
  ) {
    throw verificationRejection(
      "T041 rejected generated optional derived outputs before publication",
      producerVerification,
    );
  }
  let publishedVerification =
    producerVerification;
  let readerSync:
    OfflineReaderSyncReport | null =
    null;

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
      if (includeShareCopies) {
        await removeDerivedEntry(
          derivedDirectory,
          "OPTIONAL_DERIVED_VERIFICATION.json",
          false,
        );
        await removeDerivedEntry(
          derivedDirectory,
          "Redacted Share Copy",
          true,
        );
      }
      await context.assertHeld();
      const shareArtifacts =
        artifacts.filter(
          (artifact) =>
            !isReaderPath(
              artifact.relativePath,
            ),
        );
      for (const artifact of shareArtifacts) {
        await writeFile(
          input.runtime.filesystem,
          artifact,
        );
        await context.assertHeld();
      }
      if (reader !== null) {
        if (
          !includeShareCopies &&
          await input.runtime.filesystem.fileExists(
            OFFLINE_READER_VERIFICATION_PATH,
          )
        ) {
          // A prior receipt must not certify assets from an interrupted rewrite.
          await input.runtime.filesystem.removeFile(
            OFFLINE_READER_VERIFICATION_PATH,
          );
          await context.assertHeld();
        }
        readerSync =
          await syncOfflineReaderFiles(
            input.runtime.filesystem,
            reader.files,
            () => context.assertHeld(),
            new Set(
              includeShareCopies
                ? []
                : [
                    OFFLINE_READER_VERIFICATION_PATH,
                  ],
            ),
          );
      }
      const readerWritten =
        new Set(
          readerSync?.written ?? [],
        );
      const readerBytes =
        new Map(
          (reader?.files ?? []).map(
            (file) =>
              [
                file.relativePath,
                file.bytes,
              ] as const,
          ),
        );
      const readback =
        await Promise.all(
          artifacts.map(
            async (artifact) => {
              // Unchanged reader files were byte-compared with the disk
              // during sync; only rewritten files need a readback.
              const unchangedReader =
                isReaderPath(
                  artifact.relativePath,
                ) &&
                !readerWritten.has(
                  artifact.relativePath,
                ) &&
                readerBytes.has(
                  artifact.relativePath,
                );
              return Object.freeze({
                relativePath:
                  artifact.relativePath,
                bytes: unchangedReader
                  ? artifact.bytes
                  : await readBytes(
                      input.runtime
                        .filesystem,
                      artifact
                        .relativePath,
                    ),
              });
            },
          ),
        );
      const readbackVerification =
        await verifyOptionalDerivedOutputsYielding(
          {
            canonicalSources:
              canonical.sources,
            optionalArtifacts:
              readback,
          },
          async () => {
            await yieldToEventLoop();
            await context.assertHeld();
          },
        );
      if (
        readbackVerification
          .disposition === "fail"
      ) {
        throw verificationRejection(
          "T041 rejected persisted optional derived outputs during readback verification",
          readbackVerification,
        );
      }
      publishedVerification =
        readbackVerification;
      await context.assertHeld();
      await writeFile(
        input.runtime.filesystem,
        verificationFile(
          publishedVerification,
          includeShareCopies
            ? OPTIONAL_DERIVED_VERIFICATION_PATH
            : OFFLINE_READER_VERIFICATION_PATH,
        ),
      );
      await context.assertHeld();
    },
  );

  return Object.freeze({
    version:
      OPTIONAL_DERIVED_PRODUCTION_VERSION,
    reader,
    readerSync,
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
