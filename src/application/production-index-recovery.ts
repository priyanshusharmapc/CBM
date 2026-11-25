import type {
  ArchiveIndexRebuildSnapshot,
  ArchiveIndexRow,
} from "../index/rebuild.js";
import type {
  FileSystemAccessArchiveAdapter,
} from "../filesystem/file-system-access.js";
import {
  parseNormalizedConversation,
} from "../domain/normalized-content.js";
import {
  sha256Bytes,
} from "../shared/sha256.js";

const RECOVERY_MAX_FILE_BYTES =
  512 * 1024 * 1024;
const CONVERSATION_RECORD =
  "_record.json" as const;
const RAW_CONVERSATION =
  "Raw Conversation.json" as const;
const NORMALIZED_CONVERSATION =
  "Normalized Conversation.json" as const;
const REQUIRED_OUTPUTS = Object.freeze([
  RAW_CONVERSATION,
  NORMALIZED_CONVERSATION,
  "Conversation.md",
  "Conversation.docx",
  "Conversation - Full Fidelity.md",
  "Conversation - Full Fidelity.docx",
  "_verification.json",
  CONVERSATION_RECORD,
] as const);

type JsonObject = Record<string, unknown>;

export interface ProductionIndexRecoveryReport {
  readonly snapshot: ArchiveIndexRebuildSnapshot;
  readonly recoveredConversationIds: readonly string[];
  readonly skippedConversationRoots: readonly string[];
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" &&
    value !== null &&
    !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const normalized = value.trim();
  return normalized.length === 0 ? null : normalized;
}

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0
    ? value
    : fallback;
}

function sourceBoolean(value: unknown): boolean | null {
  if (typeof value === "boolean") {
    return value;
  }
  if (value === 0 || value === 1) {
    return value === 1;
  }
  return null;
}

function recoveredArchiveFlags(
  record: JsonObject,
  raw: JsonObject,
  rawSha256: string,
  rawByteLength: number,
): {
  readonly isStarred: boolean | null;
  readonly isArchived: boolean | null;
  readonly isPinned: boolean | null;
} {
  const rawMetadata = isObject(record.raw)
    ? record.raw
    : null;
  if (
    record.schemaVersion !== 1 ||
    record.kind !== "conversation-record" ||
    rawMetadata === null ||
    rawMetadata.path !== RAW_CONVERSATION ||
    rawMetadata.sha256 !== rawSha256 ||
    rawMetadata.byteLength !== rawByteLength
  ) {
    return Object.freeze({
      isStarred: null,
      isArchived: null,
      isPinned: null,
    });
  }

  const hasPinned = Object.prototype.hasOwnProperty.call(
    raw,
    "is_pinned",
  );
  const hasPinnedTime = Object.prototype.hasOwnProperty.call(
    raw,
    "pinned_time",
  );
  const isPinned = hasPinned
    ? sourceBoolean(raw.is_pinned)
    : !hasPinnedTime
      ? null
      : raw.pinned_time === null
        ? false
        : typeof raw.pinned_time === "number" &&
            Number.isFinite(raw.pinned_time)
          ? true
          : null;

  return Object.freeze({
    isStarred: sourceBoolean(raw.is_starred),
    isArchived: sourceBoolean(raw.is_archived),
    isPinned,
  });
}

function archiveFlagScalar(value: boolean | null): 0 | 1 | null {
  return value === null ? null : value ? 1 : 0;
}

function decodeJson(bytes: Uint8Array, path: string): unknown {
  try {
    return JSON.parse(
      new TextDecoder().decode(bytes),
    ) as unknown;
  } catch (error) {
    throw new Error(
      "Recovery could not parse " +
        path +
        ": " +
        (error instanceof Error
          ? error.message
          : String(error)),
    );
  }
}

async function readBytes(
  filesystem: FileSystemAccessArchiveAdapter,
  path: string,
): Promise<Uint8Array | null> {
  if (!(await filesystem.fileExists(path))) {
    return null;
  }
  return filesystem.readAllBytes(path, {
    maxBytes: RECOVERY_MAX_FILE_BYTES,
  });
}

async function discoverConversationRoots(
  filesystem: FileSystemAccessArchiveAdapter,
  relativePath = "",
): Promise<string[]> {
  const entries = await filesystem.listDirectory(
    relativePath,
  );
  const roots: string[] = [];
  for (const entry of entries) {
    const child = relativePath.length === 0
      ? entry.name
      : relativePath + "/" + entry.name;
    if (entry.kind !== "directory") {
      continue;
    }
    if (
      child === "Index" ||
      child === "Archive System" ||
      child === "_integrity" ||
      child === "_logs" ||
      child === "_transactions" ||
      child.startsWith("Index/") ||
      child.startsWith("Archive System/")
    ) {
      continue;
    }
    if (
      await filesystem.fileExists(
        child + "/" + CONVERSATION_RECORD,
      )
    ) {
      roots.push(child);
      continue;
    }
    roots.push(
      ...(await discoverConversationRoots(
        filesystem,
        child,
      )),
    );
  }
  return roots.sort();
}

function projectContext(
  root: string,
  record: JsonObject,
): {
  readonly projectId: string | null;
  readonly projectDisplayName: string | null;
  readonly projectRelpath: string | null;
  readonly sourceScope: "general" | "project";
} {
  const segments = root.split("/");
  const conversationsIndex =
    segments.indexOf("Conversations");
  if (
    segments[0] !== "Projects" ||
    conversationsIndex < 2
  ) {
    return Object.freeze({
      projectId: null,
      projectDisplayName: null,
      projectRelpath: null,
      sourceScope: "general" as const,
    });
  }
  const projectRelpath =
    segments.slice(0, conversationsIndex)
      .join("/") + "/";
  const projectDisplayName =
    nonEmptyString(record.projectName) ??
    segments[1] ??
    "Recovered Project";
  const projectId =
    nonEmptyString(record.projectId) ??
    "recovered-project-" +
      sha256Bytes(
        new TextEncoder().encode(
          projectRelpath,
        ),
      ).slice(0, 24);
  return Object.freeze({
    projectId,
    projectDisplayName,
    projectRelpath,
    sourceScope: "project" as const,
  });
}

function conversationRow(
  input: {
    readonly conversationId: string;
    readonly title: string;
    readonly root: string;
    readonly projectId: string | null;
    readonly sourceScope: string;
    readonly rawSha256: string;
    readonly normalizedSha256: string;
    readonly completenessState: string;
    readonly archiveFlags: {
      readonly isStarred: boolean | null;
      readonly isArchived: boolean | null;
      readonly isPinned: boolean | null;
    };
    readonly now: string;
  },
): ArchiveIndexRow {
  return Object.freeze({
    conversation_id: input.conversationId,
    project_id: input.projectId,
    display_title: input.title,
    canonical_relpath: input.root.replace(/\/+$/, "") + "/",
    source_scope: input.sourceScope,
    current_revision: 1,
    current_raw_sha256: input.rawSha256,
    current_normalized_sha256: input.normalizedSha256,
    completeness_state: input.completenessState,
    status:
      input.completenessState === "COMPLETE"
        ? "ACCEPTED"
        : "RECOVERY_REQUIRED",
    is_starred: archiveFlagScalar(input.archiveFlags.isStarred),
    is_archived: archiveFlagScalar(input.archiveFlags.isArchived),
    is_pinned: archiveFlagScalar(input.archiveFlags.isPinned),
    first_archived_at: input.now,
    last_checked_at: input.now,
    last_accepted_at: input.now,
    sync_check_count: 0,
    increment_count: 0,
    repair_count: 0,
    rejected_candidate_count: 0,
  });
}

function revisionRow(
  input: {
    readonly conversationId: string;
    readonly root: string;
    readonly rawSha256: string;
    readonly sourceFingerprint: string;
    readonly sourceScope: string;
    readonly completenessState: string;
    readonly messageCount: number;
    readonly exchangeCount: number;
    readonly assetCount: number;
    readonly now: string;
  },
): ArchiveIndexRow {
  return Object.freeze({
    conversation_id: input.conversationId,
    revision_no: 1,
    accepted_at: input.now,
    source_observed_at: input.now,
    raw_relpath:
      input.root.replace(/\/+$/, "") +
      "/" +
      RAW_CONVERSATION,
    raw_sha256: input.rawSha256,
    source_fingerprint: input.sourceFingerprint,
    source_class: "manual-recovery",
    completeness_state: input.completenessState,
    message_count: input.messageCount,
    exchange_count: input.exchangeCount,
    asset_count: input.assetCount,
    previous_raw_sha256: null,
    acceptance_class: "recovered-filesystem",
    acceptance_reason: "reconstructed from validated canonical files",
    run_id: null,
    is_current: 1,
  });
}

function outputRows(
  root: string,
  conversationId: string,
  existing: ReadonlyMap<string, Uint8Array>,
  now: string,
): ArchiveIndexRow[] {
  // Round 5: rows must use the same basis as the canonical engine —
  // relpath relative to the conversation folder, and no "raw" output row
  // (raw bytes are bound by conversation_revisions.raw_relpath/raw_sha256).
  // Archive-relative relpaths made Verify archive integrity join the folder
  // twice and report every rebuilt output as mismatched.
  const outputKinds: Readonly<Record<string, string>> = {
    [NORMALIZED_CONVERSATION]: "normalized",
    "Conversation.md": "standard-markdown",
    "Conversation.docx": "standard-docx",
    "Conversation - Full Fidelity.md":
      "full-fidelity-markdown",
    "Conversation - Full Fidelity.docx":
      "full-fidelity-docx",
  };
  return Object.entries(outputKinds)
    .filter(([filename]) => existing.has(filename))
    .map(([filename, outputKind]) => {
      const bytes = existing.get(filename)!;
      return Object.freeze({
        conversation_id: conversationId,
        revision_no: 1,
        output_kind: outputKind,
        relpath: filename,
        sha256: sha256Bytes(bytes),
        byte_size: bytes.byteLength,
        verifier_state: "RECOVERED",
        verified_at: now,
      });
    });
}

async function recoverOneConversation(
  filesystem: FileSystemAccessArchiveAdapter,
  root: string,
  now: string,
): Promise<{
  readonly project: ArchiveIndexRow | null;
  readonly conversation: ArchiveIndexRow;
  readonly revision: ArchiveIndexRow;
  readonly outputs: readonly ArchiveIndexRow[];
} | null> {
  const paths = new Map<string, Uint8Array>();
  for (const filename of REQUIRED_OUTPUTS) {
    const bytes = await readBytes(
      filesystem,
      root.replace(/\/+$/, "") +
        "/" +
        filename,
    );
    if (bytes !== null) {
      paths.set(filename, bytes);
    }
  }
  const recordBytes = paths.get(CONVERSATION_RECORD);
  const rawBytes = paths.get(RAW_CONVERSATION);
  const normalizedBytes = paths.get(
    NORMALIZED_CONVERSATION,
  );
  if (
    recordBytes === undefined ||
    rawBytes === undefined ||
    normalizedBytes === undefined
  ) {
    return null;
  }
  const recordValue = decodeJson(
    recordBytes,
    root + "/" + CONVERSATION_RECORD,
  );
  if (!isObject(recordValue)) {
    return null;
  }
  const conversationId =
    nonEmptyString(recordValue.conversationId);
  if (conversationId === null) {
    return null;
  }
  const rawValue = decodeJson(
    rawBytes,
    root + "/" + RAW_CONVERSATION,
  );
  if (!isObject(rawValue)) {
    return null;
  }
  const rawId =
    nonEmptyString(rawValue.id) ??
    nonEmptyString(rawValue.conversation_id);
  if (rawId !== conversationId) {
    return null;
  }
  let normalized;
  try {
    normalized = parseNormalizedConversation(
      new TextDecoder().decode(normalizedBytes),
    );
  } catch {
    return null;
  }
  if (normalized.conversationId !== conversationId) {
    return null;
  }

  const rawSha256 = sha256Bytes(rawBytes);
  const normalizedSha256 = sha256Bytes(
    normalizedBytes,
  );
  const declaredRaw = isObject(recordValue.raw)
    ? nonEmptyString(recordValue.raw.sha256)
    : null;
  const declaredNormalized =
    isObject(recordValue.normalized)
      ? nonEmptyString(
          recordValue.normalized.sha256,
        )
      : null;
  if (
    declaredRaw !== null &&
    declaredRaw !== rawSha256
  ) {
    return null;
  }
  if (
    declaredNormalized !== null &&
    declaredNormalized !== normalizedSha256
  ) {
    return null;
  }

  const archiveFlags = recoveredArchiveFlags(
    recordValue,
    rawValue,
    rawSha256,
    rawBytes.byteLength,
  );

  const complete = REQUIRED_OUTPUTS.every(
    (filename) => paths.has(filename),
  );
  const completenessState = complete
    ? "COMPLETE"
    : "PARTIAL";
  const project = projectContext(
    root,
    recordValue,
  );
  const title =
    nonEmptyString(recordValue.title) ??
    nonEmptyString(rawValue.title) ??
    root.split("/").at(-1) ??
    conversationId;
  const exchangeCount = normalized.messages
    .filter(
      (message) =>
        message.role.role === "assistant",
    ).length;
  const assetCount = normalized.messages
    .flatMap((message) => message.content)
    .filter(
      (block) =>
        block.kind === "file-attachment" ||
        block.kind === "image",
    ).length;
  const sourceFingerprint =
    "recovery:" + rawSha256;
  const projectRow = project.projectId === null
    ? null
    : Object.freeze({
        project_id: project.projectId,
        display_name:
          project.projectDisplayName ??
          project.projectId,
        canonical_relpath:
          project.projectRelpath ??
          "Projects/Recovered/",
        source_scope: "projects",
        source_fingerprint: sourceFingerprint,
        first_seen_at: now,
        last_seen_at: now,
        status: "RECOVERED",
      });
  return Object.freeze({
    project: projectRow,
    conversation: conversationRow({
      conversationId,
      title,
      root,
      projectId: project.projectId,
      sourceScope: project.sourceScope,
      rawSha256,
      normalizedSha256,
      completenessState,
      archiveFlags,
      now,
    }),
    revision: revisionRow({
      conversationId,
      root,
      rawSha256,
      sourceFingerprint,
      sourceScope: project.sourceScope,
      completenessState,
      messageCount: normalized.messages.length,
      exchangeCount,
      assetCount,
      now,
    }),
    outputs: Object.freeze(
      outputRows(
        root,
        conversationId,
        paths,
        now,
      ),
    ),
  });
}

export async function collectProductionArchiveIndexRebuildSnapshot(
  input: {
    readonly filesystem: FileSystemAccessArchiveAdapter;
    readonly archiveUuid: string;
    readonly now: string;
  },
): Promise<ProductionIndexRecoveryReport> {
  const projects = new Map<string, ArchiveIndexRow>();
  const conversations: ArchiveIndexRow[] = [];
  const revisions: ArchiveIndexRow[] = [];
  const outputs: ArchiveIndexRow[] = [];
  const ingests: ArchiveIndexRow[] = [];
  const recoveredConversationIds: string[] = [];
  const skippedConversationRoots: string[] = [];
  for (
    const root of await discoverConversationRoots(
      input.filesystem,
    )
  ) {
    try {
      const recovered =
        await recoverOneConversation(
          input.filesystem,
          root,
          input.now,
        );
      if (recovered === null) {
        skippedConversationRoots.push(root);
        continue;
      }
      if (recovered.project !== null) {
        const projectId = String(
          recovered.project.project_id,
        );
        const existing = projects.get(projectId);
        if (
          existing !== undefined &&
          existing.canonical_relpath !==
            recovered.project.canonical_relpath
        ) {
          skippedConversationRoots.push(root);
          continue;
        }
        projects.set(projectId, recovered.project);
      }
      conversations.push(recovered.conversation);
      revisions.push(recovered.revision);
      outputs.push(...recovered.outputs);
      ingests.push(Object.freeze({
        ingest_id:
          "recovery-ingest-" +
          String(
            recovered.conversation.conversation_id,
          ),
        run_id: null,
        source_type: "filesystem-recovery",
        source_ref: String(
          recovered.conversation.canonical_relpath,
        ),
        trust_class: "manual-recovery",
        completeness_state: String(
          recovered.conversation.completeness_state,
        ),
        source_sha256: String(
          recovered.conversation.current_raw_sha256,
        ),
        metadata_json: JSON.stringify({
          authority: "filesystem-and-record",
          recoveredAt: input.now,
        }),
        created_at: input.now,
      }));
      recoveredConversationIds.push(
        String(
          recovered.conversation.conversation_id,
        ),
      );
    } catch {
      skippedConversationRoots.push(root);
    }
  }

  if (conversations.length === 0) {
    throw new Error(
      "filesystem Recovery found no validated conversation records",
    );
  }

  const recoveredRuns =
    await collectRecoveredRunRows(input.filesystem);

  return Object.freeze({
    snapshot: Object.freeze({
      archiveState: Object.freeze({
        archive_uuid: input.archiveUuid,
        current_index_generation: 0,
        current_index_sha256: null,
        last_commit_id: null,
        updated_at: input.now,
      }),
      rows: Object.freeze({
        projects: Object.freeze([...projects.values()]),
        conversations: Object.freeze(conversations),
        conversation_revisions:
          Object.freeze(revisions),
        conversation_outputs:
          Object.freeze(outputs),
        ingest_sources:
          Object.freeze(ingests),
        runs: recoveredRuns,
      }),
    }),
    recoveredConversationIds: Object.freeze(
      recoveredConversationIds.sort(),
    ),
    skippedConversationRoots: Object.freeze(
      skippedConversationRoots.sort(),
    ),
  });
}

/**
 * Round 5: run history is restored from the run logs a finished or stopped
 * run leaves under _logs/<runId>/ (execution-report.json written by the T030
 * completion evaluator, or cancellation-summary.json written on Stop), so a
 * rebuilt index keeps "Last run" / "Last successful backup". Runs without
 * either file are not invented. Unreadable files are skipped.
 */
export async function collectRecoveredRunRows(
  filesystem: FileSystemAccessArchiveAdapter,
): Promise<readonly ArchiveIndexRow[]> {
  let entries: Awaited<ReturnType<FileSystemAccessArchiveAdapter["listDirectory"]>>;
  try {
    entries = await filesystem.listDirectory("_logs");
  } catch {
    return Object.freeze([]);
  }
  const rows: ArchiveIndexRow[] = [];
  for (const entry of entries) {
    if (entry.kind !== "directory" || !entry.name.startsWith("run-")) {
      continue;
    }
    const base = "_logs/" + entry.name;
    try {
      const reportBytes = await readBytes(filesystem, base + "/execution-report.json");
      const cancelBytes = reportBytes === null
        ? await readBytes(filesystem, base + "/cancellation-summary.json")
        : null;
      const source = reportBytes ?? cancelBytes;
      if (source === null) {
        continue;
      }
      const value = decodeJson(source, base);
      if (!isObject(value)) {
        continue;
      }
      const runId = nonEmptyString(value.runId);
      const mode = nonEmptyString(value.mode);
      if (runId !== entry.name || mode === null) {
        continue;
      }
      const scope = isObject(value.scope) ? value.scope : {};
      const selected = Array.isArray(scope.conversationIds)
        ? scope.conversationIds.filter((id): id is string => typeof id === "string")
        : [];
      const endedAt = nonEmptyString(value.endedAt);
      const startedAt = nonEmptyString(value.startedAt) ?? endedAt;
      if (startedAt === null) {
        continue;
      }
      const status = reportBytes === null
        ? "CANCELLED"
        : value.cleanComplete === true
          ? "COMPLETED"
          : "PARTIAL";
      const summaryPath = base + "/Run Summary.md";
      const manifestPath = base + "/run-manifest.json";
      rows.push(Object.freeze({
        run_id: runId,
        mode,
        started_at: startedAt,
        ended_at: endedAt,
        status,
        scope_json: JSON.stringify({
          mode,
          selectedConversationIds: selected,
          recoveredFrom: reportBytes === null
            ? "cancellation-summary.json"
            : "execution-report.json",
        }),
        settings_fingerprint: "recovered-from-run-log",
        archive_base_generation: null,
        archive_final_generation: null,
        summary_relpath: (await filesystem.fileExists(summaryPath)) ? summaryPath : null,
        forensic_manifest_relpath: (await filesystem.fileExists(manifestPath)) ? manifestPath : null,
      }));
    } catch {
      // A damaged run log never blocks conversation recovery.
    }
  }
  rows.sort((a, b) => String(a.run_id).localeCompare(String(b.run_id)));
  return Object.freeze(rows);
}

export async function preserveDamagedArchiveIndex(
  filesystem: FileSystemAccessArchiveAdapter,
  bytes: Uint8Array,
): Promise<string> {
  const path =
    "Index/Recovery Evidence/Archive Index.invalid." +
    sha256Bytes(bytes).slice(0, 24) +
    ".sqlite";
  await filesystem.ensureDirectory(
    "Index/Recovery Evidence",
  );
  if (!(await filesystem.fileExists(path))) {
    await filesystem.writeBytes(path, bytes);
  }
  return path;
}

export async function archiveUuidFromRecoveryEvidence(
  filesystem: FileSystemAccessArchiveAdapter,
): Promise<string | null> {
  for (const path of [
    "BACKUP_COMPLETE.json",
    "_integrity/archive-manifest.json",
  ]) {
    const bytes = await readBytes(filesystem, path);
    if (bytes === null) {
      continue;
    }
    try {
      const value = decodeJson(bytes, path);
      if (isObject(value)) {
        const archiveUuid =
          nonEmptyString(value.archiveUuid);
        if (archiveUuid !== null) {
          return archiveUuid;
        }
      }
    } catch {
      // A damaged evidence file must not prevent other recovery evidence
      // from being considered.
    }
  }
  return null;
}
